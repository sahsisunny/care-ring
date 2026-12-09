import { NativeModulesProxy } from 'expo-modules-core';
import type { AudioRoute, ImuSample, PhoneSignalSample } from '@carering/drive-core';

export interface TelematicsBatchEvent {
  imuSamples: ImuSample[];
  phoneSignals: PhoneSignalSample[];
}

export interface TelematicsCapabilities {
  nativeModuleAvailable: boolean;
  hardwareFifoBatching: boolean;
  callObserverSupported: boolean;
  screenUnlockBroadcastSupported: boolean;
}

const NativeModule: any = NativeModulesProxy.CareRingTelematics ?? null;

export function getTelematicsCapabilities(): TelematicsCapabilities {
  if (!NativeModule) {
    return {
      nativeModuleAvailable: false,
      hardwareFifoBatching: false,
      callObserverSupported: false,
      screenUnlockBroadcastSupported: false,
    };
  }
  return {
    nativeModuleAvailable: true,
    hardwareFifoBatching: true,
    callObserverSupported: true,
    screenUnlockBroadcastSupported: true,
  };
}

export async function startNativeTelematics(hz = 25): Promise<boolean> {
  if (!NativeModule?.startSensing) return false;
  return await NativeModule.startSensing(hz);
}

export async function stopNativeTelematics(): Promise<void> {
  if (!NativeModule?.stopSensing) return;
  await NativeModule.stopSensing();
}

export async function drainNativeTelematicsBuffer(): Promise<TelematicsBatchEvent> {
  if (!NativeModule?.drainBuffers) {
    return { imuSamples: [], phoneSignals: [] };
  }
  return await NativeModule.drainBuffers();
}

export async function getCurrentAudioRouteAndCallState(): Promise<{
  onCall: boolean;
  audioRoute: AudioRoute;
  carConnected: boolean;
}> {
  if (!NativeModule?.getPhoneContext) {
    return { onCall: false, audioRoute: 'unknown', carConnected: false };
  }
  return await NativeModule.getPhoneContext();
}

