/** Tipuri pentru src/vendor/js-aruco2.js (js-aruco2@2.0.0, MIT), doar partea folosită. */
export interface ArucoCorner { x: number; y: number }
export interface ArucoMarker { id: number; corners: ArucoCorner[]; hammingDistance: number }
export interface ArucoImage { width: number; height: number; data: Uint8ClampedArray | Uint8Array }
export declare class Detector {
  constructor(config?: { dictionaryName?: string; maxHammingDistance?: number });
  detect(image: ArucoImage): ArucoMarker[];
}
export declare class Dictionary {
  constructor(name: string);
  codeList: string[];
  generateSVG(id: number): string;
}
export declare const AR: { Detector: typeof Detector; Dictionary: typeof Dictionary };
export declare const CV: unknown;
declare const _default: { AR: typeof AR; CV: unknown };
export default _default;
