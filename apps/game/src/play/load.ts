// The 3D engine (Three.js, Rapier) lives in this chunk, so the title screen is interactive
// before it downloads. Hovering or touching the title screen starts the download early.
export const loadPlay = () => import("./Play");
export const prefetchPlay = () => void loadPlay();
