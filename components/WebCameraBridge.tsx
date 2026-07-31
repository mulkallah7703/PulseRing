/**
 * Native stub — real implementation lives in WebCameraBridge.web.tsx.
 * Keeps Android/iOS free of HTML DOM camera code.
 */
import React, { forwardRef } from "react";
import { View, type StyleProp, type ViewStyle } from "react-native";

export type WebCameraFacing = "front" | "back";

export interface WebCameraPictureOptions {
  base64?: boolean;
  quality?: number;
  skipProcessing?: boolean;
  exif?: boolean;
}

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

export const WebCameraBridge = forwardRef<WebCameraBridgeHandle, WebCameraBridgeProps>(
  function WebCameraBridge(_props, _ref) {
    return <View />;
  }
);
