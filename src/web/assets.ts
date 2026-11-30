/**
 * The files the web app sends to the browser, as paths that work both from source and inside the built
 * program. Imported as files: from source each is the real file on disk (so an edit shows on reload); built,
 * each is carried inside the program. They used to be looked up next to the source, which the built program
 * does not have - every page answered with an error.
 */
import page from "./index.html" with { type: "file" }
import appJs from "./app.js" with { type: "file" }
// The microphone's audio-thread half: a worklet can only be loaded from a file of its own.
import voiceCapture from "./voice-capture.js" with { type: "file" }
import logo from "./logo.png" with { type: "file" }
import xtermJs from "../../node_modules/@xterm/xterm/lib/xterm.js" with { type: "file" }
import xtermCss from "../../node_modules/@xterm/xterm/css/xterm.css" with { type: "file" }
import addonFit from "../../node_modules/@xterm/addon-fit/lib/addon-fit.js" with { type: "file" }
// The 3D viewer: Google's <model-viewer>, three.js inside, one file. Loaded by the page only when it shows a model.
import modelViewer from "../../node_modules/@google/model-viewer/dist/model-viewer.min.js" with { type: "file" }
// Its decoders for compressed models (Draco meshes, KTX2 textures), from the pinned three.js it is built on. It
// would fetch them from www.gstatic.com, which the page's policy does not allow, so a compressed model failed.
import dracoWrapper from "../../node_modules/three/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js" with { type: "file" }
import dracoWasm from "../../node_modules/three/examples/jsm/libs/draco/gltf/draco_decoder.wasm" with { type: "file" }
import basisJs from "../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.js" with { type: "file" }
import basisWasm from "../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm" with { type: "file" }

export const ASSETS = { page, appJs, voiceCapture, logo, xtermJs, xtermCss, addonFit, modelViewer, dracoWrapper, dracoWasm, basisJs, basisWasm } as unknown as Record<
  "page" | "appJs" | "voiceCapture" | "logo" | "xtermJs" | "xtermCss" | "addonFit" | "modelViewer" | "dracoWrapper" | "dracoWasm" | "basisJs" | "basisWasm",
  string
>
