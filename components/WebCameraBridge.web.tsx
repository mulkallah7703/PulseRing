/**
 * WebCameraBridge — web-only camera adapter (Metro resolves this on web).
 * Emulates expo-camera CameraView's takePictureAsync so CameraSection's
 * existing vision pipeline can stay unchanged.
 *
 * Safe to delete with the native stub: Android/iOS never execute this file.
 */
import React, {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import COLORS from "@/constants/colors";

export type WebCameraFacing = "front" | "back";

export interface WebCameraPictureOptions {
  base64?: boolean;
  quality?: number;
  skipProcessing?: boolean;
  exif?: boolean;
}

/** Matches the shape useVisionEngine expects from CameraView.takePictureAsync */
export interface WebCameraPictureResult {
  uri: string;
  width: number;
  height: number;
  base64?: string;
}

export interface WebCameraBridgeHandle {
  takePictureAsync: (
    options?: WebCameraPictureOptions
  ) => Promise<WebCameraPictureResult | undefined>;
}

export interface WebCameraBridgeProps {
  facing?: WebCameraFacing;
  onCameraReady?: () => void;
  style?: StyleProp<ViewStyle>;
}

type BridgePhase = "starting" | "ready" | "denied" | "error";

/** Single-responsibility: draw current video frame to JPEG data URL. */
function captureVideoFrame(
  video: HTMLVideoElement,
  quality: number
): WebCameraPictureResult | undefined {
  if (video.videoWidth <= 0 || video.videoHeight <= 0) return undefined;

  const width = video.videoWidth;
  const height = video.videoHeight;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return undefined;

  ctx.drawImage(video, 0, 0, width, height);
  const q = Math.min(1, Math.max(0.1, quality));
  const dataUrl = canvas.toDataURL("image/jpeg", q);
  const base64 = dataUrl.includes(",") ? dataUrl.split(",")[1] : dataUrl;

  return { uri: dataUrl, width, height, base64 };
}

function isSecureContext(): boolean {
  if (typeof window === "undefined") return false;
  if (window.isSecureContext) return true;
  const host = window.location.hostname;
  return host === "localhost" || host === "127.0.0.1" || host.endsWith(".localhost");
}

export const WebCameraBridge = forwardRef<WebCameraBridgeHandle, WebCameraBridgeProps>(
  function WebCameraBridge({ facing = "back", onCameraReady, style }, ref) {
    const videoRef = useRef<HTMLVideoElement | null>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const readySent = useRef(false);
    const [phase, setPhase] = useState<BridgePhase>("starting");
    const [errorMessage, setErrorMessage] = useState<string>("");
    const [retryKey, setRetryKey] = useState(0);

    const stopStream = useCallback(() => {
      const stream = streamRef.current;
      if (stream) {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            /* ignore */
          }
        });
        streamRef.current = null;
      }
      if (videoRef.current) {
        videoRef.current.srcObject = null;
      }
    }, []);

    useEffect(() => {
      let cancelled = false;
      readySent.current = false;
      setPhase("starting");
      setErrorMessage("");

      async function start() {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
          setPhase("error");
          setErrorMessage("Camera is not supported in this browser.");
          return;
        }
        if (!isSecureContext()) {
          setPhase("error");
          setErrorMessage("Camera requires HTTPS or localhost.");
          return;
        }

        stopStream();

        const facingMode = facing === "front" ? "user" : "environment";

        try {
          let stream: MediaStream;
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: {
                facingMode: { ideal: facingMode },
                width: { ideal: 1280 },
                height: { ideal: 720 },
              },
            });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: false,
              video: true,
            });
          }

          if (cancelled) {
            stream.getTracks().forEach((t) => t.stop());
            return;
          }

          streamRef.current = stream;

          let video = videoRef.current;
          for (let i = 0; i < 20 && !video; i++) {
            await new Promise((r) => setTimeout(r, 50));
            video = videoRef.current;
          }
          if (!video) {
            stream.getTracks().forEach((t) => t.stop());
            setPhase("error");
            setErrorMessage("Failed to attach camera preview.");
            return;
          }

          video.srcObject = stream;
          video.muted = true;
          video.defaultMuted = true;
          video.playsInline = true;
          video.setAttribute("playsinline", "true");
          video.setAttribute("webkit-playsinline", "true");
          video.autoplay = true;

          try {
            await video.play();
          } catch {
            /* metadata handlers below still mark ready */
          }

          const markReady = () => {
            if (cancelled || readySent.current) return;
            if (video && video.videoWidth > 0) {
              readySent.current = true;
              setPhase("ready");
              onCameraReady?.();
            }
          };

          if (video.readyState >= 2 && video.videoWidth > 0) {
            markReady();
          } else {
            video.onloadedmetadata = () => markReady();
            video.onplaying = () => markReady();
          }
        } catch (err: any) {
          if (cancelled) return;
          stopStream();
          const name = err?.name || "";
          if (name === "NotAllowedError" || name === "PermissionDeniedError") {
            setPhase("denied");
            setErrorMessage("Camera permission denied.");
          } else if (name === "NotFoundError" || name === "DevicesNotFoundError") {
            setPhase("error");
            setErrorMessage("No camera found.");
          } else if (name === "NotReadableError" || name === "TrackStartError") {
            setPhase("error");
            setErrorMessage("Camera is already in use.");
          } else {
            setPhase("error");
            setErrorMessage(err?.message || "Unable to start camera.");
          }
        }
      }

      void start();

      return () => {
        cancelled = true;
        stopStream();
      };
    }, [facing, onCameraReady, retryKey, stopStream]);

    useImperativeHandle(
      ref,
      () => ({
        takePictureAsync: async (
          options?: WebCameraPictureOptions
        ): Promise<WebCameraPictureResult | undefined> => {
          const video = videoRef.current;
          if (!video) return undefined;

          const quality =
            typeof options?.quality === "number" ? options.quality : 0.7;
          const frame = captureVideoFrame(video, quality);
          if (!frame) return undefined;

          return {
            uri: frame.uri,
            width: frame.width,
            height: frame.height,
            base64: options?.base64 ? frame.base64 : undefined,
          };
        },
      }),
      []
    );

    const setVideoNode = useCallback((node: HTMLVideoElement | null) => {
      videoRef.current = node;
    }, []);

    const onRetry = useCallback(() => {
      setRetryKey((k) => k + 1);
    }, []);

    const showOverlay = phase !== "ready";

    return (
      <View style={[styles.root, style]}>
        {React.createElement("video", {
          ref: setVideoNode,
          muted: true,
          autoPlay: true,
          playsInline: true,
          controls: false,
          "aria-label": "Live camera preview",
          style: {
            position: "absolute",
            top: 0,
            left: 0,
            width: "100%",
            height: "100%",
            objectFit: "cover",
            backgroundColor: "#000",
            opacity: phase === "ready" ? 1 : 0,
            pointerEvents: "none",
          } as React.CSSProperties,
        })}

        {showOverlay && (
          <View style={styles.overlay}>
            {phase === "starting" && (
              <Text style={styles.overlayText}>Starting camera…</Text>
            )}
            {(phase === "denied" || phase === "error") && (
              <>
                <MaterialCommunityIcons
                  name="camera-off"
                  size={32}
                  color={COLORS.textMuted}
                />
                <Text style={styles.overlayText}>
                  {errorMessage || "Camera access required"}
                </Text>
                <Pressable style={styles.retryBtn} onPress={onRetry}>
                  <Text style={styles.retryBtnText}>Enable Camera</Text>
                </Pressable>
              </>
            )}
          </View>
        )}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: "#000",
    overflow: "hidden",
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: COLORS.bgCard,
    gap: 12,
    paddingHorizontal: 24,
  },
  overlayText: {
    color: COLORS.textSecondary,
    fontSize: 14,
    textAlign: "center",
  },
  retryBtn: {
    marginTop: 4,
    backgroundColor: COLORS.cyan,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryBtnText: {
    color: COLORS.black,
    fontWeight: "700",
    fontSize: 14,
  },
});
