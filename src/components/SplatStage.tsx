import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { SparkRenderer, SplatMesh } from '@sparkjsdev/spark';

export interface SplatOrbitTarget {
  /** Normalized horizontal orbit in [-1, 1] */
  yaw: number;
  /** Normalized vertical orbit in [-1, 1] */
  pitch: number;
}

export interface SplatStageProps {
  url: string;
  orbitRef: React.MutableRefObject<SplatOrbitTarget>;
  onReady?: () => void;
  onError?: () => void;
}

const MAX_YAW_RAD = THREE.MathUtils.degToRad(12);
const MAX_PITCH_RAD = THREE.MathUtils.degToRad(5.5);

export const SplatStage: React.FC<SplatStageProps> = ({
  url,
  orbitRef,
  onReady,
  onError,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas || !url) return;

    setVisible(false);

    // Verify WebGL2 availability before initializing Three/Spark
    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', {
        antialias: false,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
    } catch {
      gl = null;
    }

    if (!gl) {
      onError?.();
      return;
    }

    let disposed = false;
    let rafId = 0;
    let firstFrameRendered = false;
    let splatLoaded = false;

    const renderer = new THREE.WebGLRenderer({
      canvas,
      context: gl,
      antialias: false,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 80);
    camera.position.set(0, 0, 0);
    camera.lookAt(0, 0, -3.8);

    const spark = new SparkRenderer({ renderer });
    scene.add(spark);

    const splat = new SplatMesh({
      url,
      onLoad: () => {
        if (disposed) return;
        splatLoaded = true;
      },
    });
    scene.add(splat);

    splat.initialized.catch(() => {
      if (!disposed) {
        onError?.();
      }
    });

    const resize = () => {
      if (disposed) return;
      const w = Math.max(1, container.clientWidth);
      const h = Math.max(1, container.clientHeight);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h, false);
    };
    resize();

    const ro = new ResizeObserver(resize);
    ro.observe(container);

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let curYaw = 0;
    let curPitch = 0;
    let lastTime = performance.now();
    const startTime = lastTime;

    const tick = (now: number) => {
      if (disposed) return;
      rafId = requestAnimationFrame(tick);
      if (document.hidden) {
        lastTime = now;
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const elapsed = (now - startTime) / 1000;

      const targetYaw = THREE.MathUtils.clamp(orbitRef.current.yaw, -1, 1) * MAX_YAW_RAD;
      const targetPitch = THREE.MathUtils.clamp(orbitRef.current.pitch, -1, 1) * MAX_PITCH_RAD;

      const damp = 1 - Math.exp(-dt * 7.5);
      curYaw += (targetYaw - curYaw) * damp;
      curPitch += (targetPitch - curPitch) * damp;

      const breathYaw = reducedMotion ? 0 : Math.sin(elapsed * 0.42) * 0.015;
      const breathPitch = reducedMotion ? 0 : Math.cos(elapsed * 0.31) * 0.008;

      const yaw = curYaw + breathYaw;
      const pitch = curPitch + breathPitch;

      // Constrained orbital parallax: subtle lateral shift + gentle counter-pan keeps framing airtight
      camera.position.set(
        Math.sin(yaw) * 0.38,
        Math.sin(pitch) * 0.16,
        0
      );
      camera.lookAt(
        -Math.sin(yaw) * 0.55,
        -Math.sin(pitch) * 0.24,
        -3.8
      );

      renderer.render(scene, camera);

      if (splatLoaded && !firstFrameRendered) {
        firstFrameRendered = true;
        setVisible(true);
        onReady?.();
      }
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      disposed = true;
      cancelAnimationFrame(rafId);
      ro.disconnect();
      scene.remove(splat);
      scene.remove(spark);
      try {
        splat.dispose();
      } catch {
        /* ignore */
      }
      try {
        renderer.dispose();
      } catch {
        /* ignore */
      }
    };
  }, [url]);

  return (
    <div
      ref={containerRef}
      className={`play-splat-stage ${visible ? 'is-ready' : ''}`}
      aria-hidden="true"
    >
      <canvas ref={canvasRef} className="play-splat-canvas" />
    </div>
  );
};

export default SplatStage;
