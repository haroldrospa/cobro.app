// Helper de plataforma compartido — detecta la app nativa empaquetada con
// Capacitor (Android e iOS) incluso antes de que el bridge termine de inyectar
// window.Capacitor cuando se carga vía server.url.
import { Capacitor } from '@capacitor/core';

const getUA = (): string =>
  typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';

/** true solo dentro de la app nativa de Android empaquetada con Capacitor. */
export function isAndroidNative(): boolean {
  return (
    (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') ||
    getUA().includes('CobroApp-Android')
  );
}

/** true solo dentro de la app nativa de iOS empaquetada con Capacitor. */
export function isIOSNative(): boolean {
  return (
    (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'ios') ||
    getUA().includes('CobroApp-iOS')
  );
}

/** true dentro de la app móvil nativa (iOS o Android). */
export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform() || isAndroidNative() || isIOSNative();
}

/** Origen público web para QR y enlaces compartibles. */
export function getPublicWebOrigin(): string {
  if (isNativeApp()) return 'https://cobroapp.app';
  return typeof window !== 'undefined' ? window.location.origin : 'https://cobroapp.app';
}
