import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation } from '@tanstack/react-query';
import { useSharedValue, runOnJS } from 'react-native-reanimated';
import {
  Camera,
  CommonResolutions,
  useCameraDevice,
  useCameraPermission,
  useFrameOutput,
  usePhotoOutput,
  type Frame,
} from 'react-native-vision-camera';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../src/theme/ThemeProvider';
import { Button } from '../src/components/Button';
import { Banner, ErrorState } from '../src/components/Feedback';
import { CaptureStatusPill, GuidanceOverlay } from '../src/features/scanner/GuidanceOverlay';
import { apiUpload } from '../src/lib/api';
import { recordDebugError } from '../src/lib/errors';
import { guidanceFor, type CaptureHint } from '../src/cv/detection';
import { analyzeScannerFrame } from '../src/cv/scanner';
import type { Scan } from '../src/types/api';

/** The guidance the scanner is currently showing. */
interface GuidanceState {
  hint: CaptureHint;
  ready: boolean;
  corners: Array<{ x: number; y: number }> | null;
  frameWidth: number;
  frameHeight: number;
}

const INITIAL_GUIDANCE: GuidanceState = {
  hint: 'no_document',
  ready: false,
  corners: null,
  frameWidth: 0,
  frameHeight: 0,
};

/**
 * The camera scanner.
 *
 * The live preview is analysed on the device, frame by frame, so the user
 * gets immediate guidance and the camera feed never has to leave the
 * phone. Only the captured still image is uploaded, and the server runs the
 * full recognition pipeline over it.
 */
export default function ScanScreen(): React.JSX.Element {
  const { colors, spacing, typography, radii } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();

  const device = useCameraDevice('back');
  const { hasPermission, requestPermission, canRequestPermission } = useCameraPermission();

  const [guidance, setGuidance] = useState<GuidanceState>(INITIAL_GUIDANCE);
  const [capturing, setCapturing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [errorDetail, setErrorDetail] = useState<unknown>(null);
  const [viewSize, setViewSize] = useState({ width: 0, height: 0 });

  // The analysis runs in the camera's worklet runtime; the results travel
  // back to JavaScript through a shared value.
  const latest = useSharedValue<{
    hint: CaptureHint;
    ready: boolean;
    corners: Array<{ x: number; y: number }> | null;
    width: number;
    height: number;
    stamp: number;
  }>({
    hint: 'no_document',
    ready: false,
    corners: null,
    width: 0,
    height: 0,
    stamp: 0,
  });

  const stableSince = useRef<number>(0);
  const capturedRef = useRef(false);

  useEffect(() => {
    if (!hasPermission && canRequestPermission) {
      void requestPermission();
    }
  }, [hasPermission, canRequestPermission, requestPermission]);

  const applyGuidance = useCallback(
    (next: {
      hint: CaptureHint;
      ready: boolean;
      corners: Array<{ x: number; y: number }> | null;
      width: number;
      height: number;
    }) => {
      setGuidance({
        hint: next.hint,
        ready: next.ready,
        corners: next.corners,
        frameWidth: next.width,
        frameHeight: next.height,
      });
    },
    [],
  );

  const onFrame = useCallback(
    (frame: Frame) => {
      'worklet';
      try {
        const planes = frame.getPlanes();
        const plane = planes[0];
        if (!plane) return;

        const bytes = new Uint8Array(plane.getPixelBuffer());
        const scanner = analyzeScannerFrame(
          bytes,
          plane.width,
          plane.height,
          plane.bytesPerRow,
        );

        const result = guidanceFor(scanner.metrics);

        latest.value = {
          hint: result.hint,
          ready: result.ready,
          corners: result.metrics.corners,
          width: scanner.frameWidth,
          height: scanner.frameHeight,
          stamp: latest.value.stamp + 1,
        };
      } catch {
        // A frame that cannot be read is simply skipped.
      } finally {
        frame.dispose();
      }
    },
    [latest],
  );

  const frameOutput = useFrameOutput({
    pixelFormat: 'yuv',
    targetResolution: CommonResolutions.VGA_16_9,
    dropFramesWhileBusy: true,
    onFrame,
  });

  const photoOutput = usePhotoOutput({
    targetResolution: CommonResolutions.UHD_4_3,
    qualityPrioritization: 'quality',
  });

  // The frame output produces results far faster than the screen can show
  // them, so the UI is updated on a timer rather than on every frame.
  useEffect(() => {
    const timer = setInterval(() => {
      const value = latest.value;
      setGuidance((previous) => {
        if (
          previous.hint === value.hint &&
          previous.ready === value.ready &&
          previous.corners === value.corners &&
          previous.frameWidth === value.width
        ) {
          return previous;
        }
        return {
          hint: value.hint,
          ready: value.ready,
          corners: value.corners,
          frameWidth: value.width,
          frameHeight: value.height,
        };
      });
    }, 120);

    return () => clearInterval(timer);
  }, [latest]);

  const uploadMutation = useMutation({
    mutationFn: async (filePath: string) => {
      const response = await apiUpload<{ scan: Scan }>('/scans', {
        uri: `file://${filePath}`,
        name: 'sheet.jpg',
        type: 'image/jpeg',
      });
      return response.scan;
    },
    onSuccess: (scan) => {
      setUploading(false);
      setCapturing(false);
      capturedRef.current = false;

      if (scan.responses.length === 0) {
        const message =
          scan.detection.warnings?.[0] ??
          'No answer bubbles were found on the sheet. Please try again.';
        setError(message);
        setErrorDetail(scan.detection);
        recordDebugError(new Error(message), 'Scanner', 'No answer bubbles detected', {
          scanId: scan.id,
          detection: scan.detection,
        });
        return;
      }

      router.push({ pathname: '/scan/confirm', params: { scanId: scan.id } });
    },
    onError: (mutationError) => {
      setUploading(false);
      setCapturing(false);
      capturedRef.current = false;
      setError(
        mutationError instanceof Error
          ? mutationError.message
          : 'The sheet could not be uploaded. Please try again.',
      );
      setErrorDetail(mutationError);
    },
  });

  const capture = useCallback(async () => {
    if (capturing || uploading || capturedRef.current) return;

    capturedRef.current = true;
    setCapturing(true);
    setError(null);
    setErrorDetail(null);

    try {
      const photo = await photoOutput.capturePhotoToFile({ flashMode: 'off' }, {});
      setUploading(true);
      uploadMutation.mutate(photo.filePath);
    } catch (captureError) {
      capturedRef.current = false;
      setCapturing(false);
      setError(
        captureError instanceof Error
          ? captureError.message
          : 'The photo could not be taken. Please try again.',
      );
      setErrorDetail(captureError);
      recordDebugError(captureError, 'Scanner', 'Camera capture failed');
    }
  }, [capturing, uploading, photoOutput, uploadMutation]);

  // The automatic capture fires once the sheet has been steady and ready
  // for a moment.
  useEffect(() => {
    if (!guidance.ready) {
      stableSince.current = 0;
      return;
    }

    const now = Date.now();
    if (stableSince.current === 0) {
      stableSince.current = now;
      return;
    }

    if (now - stableSince.current >= 900 && !capturedRef.current) {
      void capture();
    }
  }, [guidance.ready, capture]);

  const hintColor = useMemo(() => {
    switch (guidance.hint) {
      case 'ready':
        return colors.success;
      case 'improve_lighting':
      case 'hold_steady':
        return colors.warning;
      case 'no_document':
      case 'move_closer':
        return colors.info;
      case 'keep_sheet_visible':
      default:
        return colors.primaryLight;
    }
  }, [guidance.hint, colors]);

  if (!hasPermission) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: colors.background,
          alignItems: 'center',
          justifyContent: 'center',
          padding: spacing.xl,
          gap: spacing.lg,
        }}
      >
        <Text style={[typography.title2, { color: colors.text, textAlign: 'center' }]}>
          Camera access is needed
        </Text>
        <Text
          style={[
            typography.body,
            { color: colors.textSecondary, textAlign: 'center', maxWidth: 320 },
          ]}
        >
          The scanner uses the camera to find and read the answer sheet. Nothing is recorded and the
          camera feed never leaves your device.
        </Text>

        {canRequestPermission ? (
          <Button label="Allow camera access" onPress={() => void requestPermission()} />
        ) : (
          <Button
            label="Open Settings"
            onPress={() => void Linking.openSettings()}
            variant="outline"
          />
        )}
      </View>
    );
  }

  if (!device) {
    return (
      <ErrorState
        title="No camera available"
        message="This device does not report a usable camera. Answer sheets can still be imported from a photo in the library."
        style={{ flex: 1, justifyContent: 'center' }}
      />
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000000' }}>
      <Camera
        style={StyleSheet.absoluteFill}
        device={device}
        isActive
        outputs={[photoOutput, frameOutput]}
        resizeMode="cover"
        onLayout={(event) => {
          const { width, height } = event.nativeEvent.layout;
          setViewSize((current) =>
            current.width === width && current.height === height
              ? current
              : { width, height },
          );
        }}
      />

      {/* The detected sheet outline. */}
      <GuidanceOverlay
        corners={guidance.corners && guidance.corners.length === 4 ? guidance.corners : null}
        frameWidth={guidance.frameWidth}
        frameHeight={guidance.frameHeight}
        viewWidth={viewSize.width}
        viewHeight={viewSize.height}
        tone={hintColor}
      />

      {/* The top bar. */}
      <View
        style={{
          position: 'absolute',
          top: insets.top + spacing.md,
          left: spacing.xl,
          right: spacing.xl,
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Close the scanner"
          onPress={() => router.back()}
          hitSlop={12}
          style={{
            width: 40,
            height: 40,
            borderRadius: 20,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: 'rgba(0,0,0,0.5)',
          }}
        >
          <Text style={{ color: '#FFFFFF', fontSize: 20 }}>×</Text>
        </Pressable>

        <Text style={[typography.title3, { color: '#FFFFFF' }]}>Scan OMR Sheet</Text>

        <View style={{ width: 40 }} />
      </View>

      {/* The guidance and the capture controls. */}
      <View
        style={{
          position: 'absolute',
          left: spacing.xl,
          right: spacing.xl,
          bottom: insets.bottom + spacing.xl,
          gap: spacing.lg,
          alignItems: 'center',
        }}
      >
        {error ? (
          <Banner
            tone="danger"
            message={error}
            error={errorDetail}
            style={{ alignSelf: 'stretch' }}
          />
        ) : null}

        <CaptureStatusPill
          hint={guidance.hint}
          capturing={capturing || uploading}
        />

        {uploading ? (
          <ActivityIndicator size="large" color="#FFFFFF" />
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Capture the sheet"
            accessibilityHint="Takes a photo of the answer sheet"
            onPress={() => void capture()}
            disabled={capturing || uploading}
            style={({ pressed }) => ({
              width: 76,
              height: 76,
              borderRadius: 38,
              borderWidth: 4,
              borderColor: 'rgba(255,255,255,0.85)',
              backgroundColor: pressed ? 'rgba(255,255,255,0.85)' : colors.primary,
              alignItems: 'center',
              justifyContent: 'center',
            })}
          >
            {capturing ? (
              <ActivityIndicator color="#FFFFFF" />
            ) : (
              <View
                style={{
                  width: 26,
                  height: 26,
                  borderRadius: 13,
                  backgroundColor: '#FFFFFF',
                }}
              />
            )}
          </Pressable>
        )}

        <Text style={[typography.caption, { color: 'rgba(255,255,255,0.72)' }]}>
          Hold the phone parallel to the sheet and fill the frame with it.
        </Text>
      </View>
    </View>
  );
}
