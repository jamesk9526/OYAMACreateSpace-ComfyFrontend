import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Asset } from '../../shared/domain';

export function ModelPreview({ asset }: { asset: Asset }) {
  const host = useRef<HTMLDivElement>(null);
  const [message, setMessage] = useState('Loading model…');
  const [clips, setClips] = useState<{ name: string; duration: number }[]>([]);
  const [clip, setClip] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [skeleton, setSkeleton] = useState(false);
  const playback = useRef<{
    select: (index: number) => void;
    play: (value: boolean) => void;
    seek: (value: number) => void;
    bones: (value: boolean) => void;
    rest: () => void;
  } | null>(null);
  useEffect(() => {
    const container = host.current;
    if (!container) return;
    const abort = new AbortController();
    let stopped = false;
    let renderer: THREE.WebGLRenderer | undefined,
      controls: OrbitControls | undefined,
      root: THREE.Object3D | undefined;
    let observer: ResizeObserver | undefined;
    let mixer: THREE.AnimationMixer | undefined;
    let helper: THREE.SkeletonHelper | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    const dispose = (object: THREE.Object3D) =>
      object.traverse((item) => {
        if (item instanceof THREE.Mesh) {
          if (item instanceof THREE.SkinnedMesh) item.skeleton.dispose();
          item.geometry.dispose();
          for (const material of Array.isArray(item.material) ? item.material : [item.material]) {
            for (const value of Object.values(material))
              if (value instanceof THREE.Texture) {
                value.dispose();
                if (value.image instanceof ImageBitmap) value.image.close();
              }
            material.dispose();
          }
        }
      });
    setMessage('Loading model…');
    setClips([]);
    setClip(0);
    setPlaying(false);
    setTime(0);
    setSkeleton(false);
    void (async () => {
      const response = await fetch(asset.url, { signal: abort.signal });
      if (!response.ok) throw new Error('Managed model could not be opened.');
      const bytes = await response.arrayBuffer();
      const view = new DataView(bytes);
      if (
        bytes.byteLength < 20 ||
        view.getUint32(0, true) !== 0x46546c67 ||
        view.getUint32(4, true) !== 2 ||
        view.getUint32(8, true) !== bytes.byteLength ||
        view.getUint32(16, true) !== 0x4e4f534a
      )
        throw new Error('Invalid GLB model.');
      const length = view.getUint32(12, true);
      if (length > bytes.byteLength - 20) throw new Error('Invalid GLB metadata.');
      const metadata = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length)));
      if (
        [...(metadata.buffers || []), ...(metadata.images || [])].some(
          (entry: { uri?: string }) => entry.uri,
        )
      )
        throw new Error('Model must contain embedded textures and geometry.');
      const gltf = await new GLTFLoader().parseAsync(bytes, '');
      if (stopped) {
        dispose(gltf.scene);
        return;
      }
      root = gltf.scene;
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      container.appendChild(renderer.domElement);
      const scene = new THREE.Scene();
      const framed = new THREE.Group();
      framed.add(root);
      scene.add(framed);
      scene.add(new THREE.HemisphereLight(0xffffff, 0x888888, 3));
      const light = new THREE.DirectionalLight(0xffffff, 3);
      light.position.set(3, 4, 5);
      scene.add(light);
      const box = new THREE.Box3().setFromObject(root),
        center = box.getCenter(new THREE.Vector3());
      const radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.01);
      framed.position.sub(center);
      helper = new THREE.SkeletonHelper(root);
      helper.visible = false;
      for (const material of Array.isArray(helper.material) ? helper.material : [helper.material])
        material.depthTest = false;
      helper.renderOrder = 10;
      scene.add(helper);
      mixer = new THREE.AnimationMixer(root);
      let action: THREE.AnimationAction | undefined;
      let selectedIndex = 0;
      const select = (index: number) => {
        selectedIndex = index;
        mixer!.stopAllAction();
        const selected = gltf.animations[index];
        action = selected ? mixer!.clipAction(selected).reset().play() : undefined;
        if (action) action.paused = true;
        mixer!.update(0);
      };
      playback.current = {
        select,
        play: (value) => {
          if (!action) select(selectedIndex);
          if (action) action.paused = !value;
        },
        seek: (value) => {
          if (!action) select(selectedIndex);
          if (action) {
            action.time = value;
            mixer!.update(0);
          }
        },
        bones: (value) => {
          if (helper) helper.visible = value;
        },
        rest: () => {
          mixer!.stopAllAction();
          action = undefined;
        },
      };
      setClips(
        gltf.animations.map((animation, index) => ({
          name: animation.name || `Clip ${index + 1}`,
          duration: animation.duration,
        })),
      );
      const clock = new THREE.Clock();
      timer = setInterval(() => {
        if (!stopped && action) setTime(action.time);
      }, 200);
      const camera = new THREE.PerspectiveCamera(40, 1, radius / 100, radius * 100);
      camera.position.set(radius * 1.8, radius * 0.9, radius * 2.2);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      const resize = () => {
        if (!renderer) return;
        const width = Math.max(1, container.clientWidth),
          height = Math.max(1, container.clientHeight);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
      };
      observer = new ResizeObserver(resize);
      observer.observe(container);
      resize();
      renderer.setAnimationLoop(() => {
        mixer?.update(Math.min(clock.getDelta(), 0.1));
        controls?.update();
        renderer?.render(scene, camera);
      });
      let triangles = 0,
        bones = 0;
      root.traverse((item) => {
        if (item instanceof THREE.Bone) bones++;
        if (item instanceof THREE.Mesh)
          triangles += (item.geometry.index?.count || item.geometry.attributes.position.count) / 3;
      });
      setMessage(
        `${Math.round(triangles).toLocaleString()} triangles${bones ? ` · ${bones} bones` : ''} · Drag to rotate · Scroll to zoom`,
      );
    })().catch((error) => {
      if (!stopped) setMessage(error instanceof Error ? error.message : String(error));
    });
    return () => {
      stopped = true;
      abort.abort();
      observer?.disconnect();
      controls?.dispose();
      playback.current = null;
      clearInterval(timer);
      mixer?.stopAllAction();
      if (root) mixer?.uncacheRoot(root);
      helper?.dispose();
      renderer?.setAnimationLoop(null);
      if (root) dispose(root);
      renderer?.dispose();
      renderer?.domElement.remove();
    };
  }, [asset.id, asset.url]);
  return (
    <div className="model-preview" aria-label="3D model preview">
      <div className="model-viewport" ref={host} />
      <div className="model-playback">
        <button
          className="smallbtn"
          aria-pressed={skeleton}
          onClick={() => {
            playback.current?.bones(!skeleton);
            setSkeleton(!skeleton);
          }}
        >
          Bones
        </button>
        {!!clips.length && (
          <>
            <select
              className="control"
              aria-label="Animation clip"
              value={clip}
              onChange={(event) => {
                const index = Number(event.target.value);
                playback.current?.select(index);
                setClip(index);
                setPlaying(false);
                setTime(0);
              }}
            >
              {clips.map((item, index) => (
                <option key={index} value={index}>
                  {item.name}
                </option>
              ))}
            </select>
            <button
              className="smallbtn"
              onClick={() => {
                playback.current?.play(!playing);
                setPlaying(!playing);
              }}
            >
              {playing ? 'Pause' : 'Play'}
            </button>
            <input
              type="range"
              aria-label="Animation time"
              min={0}
              max={clips[clip]?.duration || 0}
              step={0.01}
              value={time}
              onChange={(event) => {
                const value = Number(event.target.value);
                playback.current?.seek(value);
                setTime(value);
              }}
            />
            <span>
              {time.toFixed(1)} / {(clips[clip]?.duration || 0).toFixed(1)}s
            </span>
            <button
              className="smallbtn"
              onClick={() => {
                playback.current?.rest();
                setPlaying(false);
                setTime(0);
              }}
            >
              Rest pose
            </button>
          </>
        )}
      </div>
      <div className="model-preview-status">{message}</div>
    </div>
  );
}
