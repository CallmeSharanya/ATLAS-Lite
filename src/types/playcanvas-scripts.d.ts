declare module "playcanvas/scripts/esm/camera-controls.mjs" {
    import type { Script, Vec3 } from "playcanvas";

    export class CameraControls extends Script {
        static scriptName: string;
        enableOrbit: boolean;
        enableFly: boolean;
        enablePan: boolean;
        focusPoint: Vec3;
        focus(focus: Vec3, resetZoom?: boolean): void;
        look(focus: Vec3, resetZoom?: boolean): void;
        reset(focus: Vec3, position: Vec3): void;
    }
}
