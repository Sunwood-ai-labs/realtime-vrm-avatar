import * as THREE from "three";
import {
  VRM,
  VRMExpressionPresetName,
  VRMLoaderPlugin,
  VRMUtils,
} from "@pixiv/three-vrm";
import {
  createVRMAnimationClip,
  VRMAnimation,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
} from "@pixiv/three-vrm-animation";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

export type AvatarLoadState =
  | { status: "loading"; progress?: number }
  | { status: "ready"; name: string }
  | { status: "error"; message: string };

const MOUTH_SHAPES = [
  VRMExpressionPresetName.Aa,
  VRMExpressionPresetName.Ih,
  VRMExpressionPresetName.Ou,
] as const;

export class VrmStage {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly controls: OrbitControls;
  private readonly clock = new THREE.Clock();
  private readonly resizeObserver: ResizeObserver;
  private readonly onLoadState: (state: AvatarLoadState) => void;
  private animationFrame = 0;
  private vrm: VRM | null = null;
  private analyser: AnalyserNode | null = null;
  private audioContext: AudioContext | null = null;
  private audioSource: MediaStreamAudioSourceNode | null = null;
  private mixer: THREE.AnimationMixer | null = null;
  private samples = new Float32Array(1024);
  private mouthLevel = 0;
  private nextBlinkAt = performance.now() + 1800;
  private blinkStartedAt = 0;
  private objectUrl: string | null = null;
  private elapsed = 0;

  constructor(
    canvas: HTMLCanvasElement,
    onLoadState: (state: AvatarLoadState) => void,
  ) {
    this.onLoadState = onLoadState;
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: "high-performance",
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;

    this.camera = new THREE.PerspectiveCamera(24, 1, 0.1, 30);
    this.camera.position.set(0, 1.42, 2.15);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.minDistance = 0.9;
    this.controls.maxDistance = 4;
    this.controls.target.set(0, 1.35, 0);

    const keyLight = new THREE.DirectionalLight(0xffe2bd, 3.1);
    keyLight.position.set(-1.8, 2.8, 2.4);
    this.scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x6ce5d5, 2.6);
    rimLight.position.set(2.5, 1.6, -1.5);
    this.scene.add(rimLight);

    const fillLight = new THREE.HemisphereLight(0xeaf8ee, 0x28312b, 1.8);
    this.scene.add(fillLight);

    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(1.35, 64),
      new THREE.MeshBasicMaterial({
        color: 0x78d8c8,
        transparent: true,
        opacity: 0.06,
      }),
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.005;
    this.scene.add(floor);

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas.parentElement ?? canvas);
    this.resize();
    this.tick();
  }

  async loadUrl(url: string, name = "AvatarSample_B.vrm") {
    this.onLoadState({ status: "loading" });
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    try {
      const gltf = await loader.loadAsync(
        url,
        (event) => {
          const progress = event.total ? event.loaded / event.total : undefined;
          this.onLoadState({ status: "loading", progress });
        },
      );
      const nextVrm = gltf.userData.vrm as VRM | undefined;
      if (!nextVrm) throw new Error("VRM データを読み込めませんでした。");

      if (this.vrm) {
        this.mixer?.stopAllAction();
        this.scene.remove(this.vrm.scene);
        VRMUtils.deepDispose(this.vrm.scene);
      }

      VRMUtils.removeUnnecessaryVertices(gltf.scene);
      VRMUtils.combineSkeletons(gltf.scene);
      VRMUtils.rotateVRM0(nextVrm);
      nextVrm.scene.traverse((object) => {
        object.frustumCulled = false;
      });

      this.vrm = nextVrm;
      this.scene.add(nextVrm.scene);
      await this.loadIdleAnimation(nextVrm);
      this.frameAvatar();
      this.onLoadState({ status: "ready", name });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "VRM の読み込みに失敗しました。";
      this.onLoadState({ status: "error", message });
    }
  }

  async loadFile(file: File) {
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.objectUrl = URL.createObjectURL(file);
    await this.loadUrl(this.objectUrl, file.name);
  }

  async attachRemoteAudio(stream: MediaStream) {
    this.detachRemoteAudio();
    this.audioContext = new AudioContext();
    await this.audioContext.resume();
    this.analyser = this.audioContext.createAnalyser();
    this.analyser.fftSize = 2048;
    this.analyser.smoothingTimeConstant = 0.62;
    this.samples = new Float32Array(this.analyser.fftSize);
    this.audioSource = this.audioContext.createMediaStreamSource(stream);
    this.audioSource.connect(this.analyser);
  }

  detachRemoteAudio() {
    this.audioSource?.disconnect();
    this.analyser?.disconnect();
    void this.audioContext?.close();
    this.audioSource = null;
    this.analyser = null;
    this.audioContext = null;
    this.mouthLevel = 0;
  }

  setEmotion(emotion: "happy" | "relaxed" | "surprised" | "neutral") {
    const manager = this.vrm?.expressionManager;
    if (!manager) return;
    for (const expression of [
      VRMExpressionPresetName.Happy,
      VRMExpressionPresetName.Relaxed,
      VRMExpressionPresetName.Surprised,
    ]) {
      manager.setValue(expression, 0);
    }
    if (emotion !== "neutral") manager.setValue(emotion, 0.42);
  }

  dispose() {
    cancelAnimationFrame(this.animationFrame);
    this.resizeObserver.disconnect();
    this.detachRemoteAudio();
    this.controls.dispose();
    if (this.vrm) VRMUtils.deepDispose(this.vrm.scene);
    if (this.objectUrl) URL.revokeObjectURL(this.objectUrl);
    this.renderer.dispose();
  }

  private frameAvatar() {
    const head = this.vrm?.humanoid.getNormalizedBoneNode("head");
    if (!head) return;
    const position = head.getWorldPosition(new THREE.Vector3());
    this.controls.target.set(position.x, position.y - 0.08, position.z);
    this.camera.position.set(position.x, position.y + 0.02, position.z + 2.15);
    this.controls.update();
  }

  private async loadIdleAnimation(vrm: VRM) {
    try {
      const loader = new GLTFLoader();
      loader.register((parser) => new VRMAnimationLoaderPlugin(parser));
      const gltf = await loader.loadAsync("/idle_loop.vrma");
      const animations = gltf.userData.vrmAnimations as
        | VRMAnimation[]
        | undefined;
      if (!animations?.[0]) return;
      if (vrm.lookAt) {
        const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
        proxy.name = "VRMLookAtQuaternionProxy";
        vrm.scene.add(proxy);
      }
      const clip = createVRMAnimationClip(animations[0], vrm);
      this.mixer = new THREE.AnimationMixer(vrm.scene);
      const action = this.mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.play();
      this.mixer.update(0);
    } catch (error) {
      console.warn("Idle animation could not be loaded:", error);
      this.mixer = null;
    }
  }

  private resize() {
    const canvas = this.renderer.domElement;
    const parent = canvas.parentElement;
    const width = parent?.clientWidth || 1;
    const height = parent?.clientHeight || 1;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
  }

  private updateLipSync() {
    const manager = this.vrm?.expressionManager;
    if (!manager) return;
    let target = 0;
    if (this.analyser) {
      this.analyser.getFloatTimeDomainData(this.samples);
      let sum = 0;
      for (const sample of this.samples) sum += sample * sample;
      const rms = Math.sqrt(sum / this.samples.length);
      target = Math.max(0, Math.min(1, (rms - 0.012) * 13));
    }
    this.mouthLevel += (target - this.mouthLevel) * (target > this.mouthLevel ? 0.54 : 0.24);
    const activeShape = MOUTH_SHAPES[Math.floor(this.elapsed * 7) % MOUTH_SHAPES.length];
    for (const shape of MOUTH_SHAPES) {
      manager.setValue(shape, shape === activeShape ? this.mouthLevel : 0);
    }
  }

  private updateBlink(now: number) {
    const manager = this.vrm?.expressionManager;
    if (!manager) return;
    if (!this.blinkStartedAt && now >= this.nextBlinkAt) {
      this.blinkStartedAt = now;
    }
    if (!this.blinkStartedAt) return;
    const phase = (now - this.blinkStartedAt) / 150;
    const value = phase < 1 ? Math.sin(Math.PI * Math.min(phase, 1)) : 0;
    manager.setValue(VRMExpressionPresetName.Blink, value);
    if (phase >= 1) {
      this.blinkStartedAt = 0;
      this.nextBlinkAt = now + 2200 + Math.random() * 2800;
    }
  }

  private tick = () => {
    this.animationFrame = requestAnimationFrame(this.tick);
    const delta = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += delta;
    const now = performance.now();

    this.controls.update();
    this.updateLipSync();
    this.updateBlink(now);

    if (this.vrm) {
      this.mixer?.update(delta);
      this.vrm.update(delta);
    }
    this.renderer.render(this.scene, this.camera);
  };
}
