"use client";

import { useEffect, useRef } from "react";

/** A real lit 3D gate. Canvas and all effects share one anchored board element. */
export function MagicPortal({ open }: { open: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const mount = host.current;
    if (!mount) return;
    let disposed = false;
    let frame = 0;
    let cleanup = () => {};
    void import("three").then(T => {
      if (disposed) return;
      const renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
      renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      renderer.setSize(180, 210, false);
      renderer.toneMapping = T.ACESFilmicToneMapping;
      mount.appendChild(renderer.domElement);
      const scene = new T.Scene();
      const camera = new T.PerspectiveCamera(36, 180 / 210, .1, 30);
      camera.position.set(0, .2, 7);
      scene.add(new T.HemisphereLight(0xb0e9ce, 0x152133, 3));
      const light = new T.PointLight(open ? 0xffd36a : 0x95ffac, 35);
      light.position.set(1, 2, 3); scene.add(light);
      const root = new T.Group(); scene.add(root);
      const metal = new T.MeshPhysicalMaterial({ color: open ? 0xe7be65 : 0x244d43, metalness: .7, roughness: .23 });
      const frameMesh = new T.Mesh(new T.TorusGeometry(1.05, .13, 16, 80), metal);
      frameMesh.scale.y = 1.28; root.add(frameMesh);
      const veil = new T.Mesh(new T.CircleGeometry(.96, 64), new T.MeshBasicMaterial({ color: open ? 0xffe7ac : 0x77dc9a, transparent: true, opacity: open ? .1 : .42, side: T.DoubleSide }));
      veil.scale.y = 1.28; root.add(veil);
      const shards: InstanceType<typeof T.Mesh>[] = [];
      for (let i = 0; i < 14; i++) {
        const angle = i / 14 * Math.PI * 2;
        const rune = new T.Mesh(new T.OctahedronGeometry(.15, 0), metal);
        rune.position.set(Math.cos(angle) * 1.12, Math.sin(angle) * 1.42, .03);
        rune.rotation.z = angle - Math.PI / 2;
        root.add(rune); shards.push(rune);
      }
      const particles: InstanceType<typeof T.Mesh>[] = [];
      const glow = new T.MeshBasicMaterial({ color: open ? 0xffdc74 : 0xa7ffbc });
      for (let i = 0; i < 28; i++) {
        const p = new T.Mesh(new T.SphereGeometry(.026, 6, 6), glow);
        root.add(p); particles.push(p);
      }
      const started = performance.now();
      const render = (now: number) => {
        const t = (now - started) / 1000;
        root.rotation.y = Math.sin(t * .5) * .15;
        veil.material.opacity = open ? .07 : .32 + Math.sin(t * 2) * .12;
        shards.forEach((s, i) => s.scale.setScalar(open ? Math.max(0, 1 - t / 2) : .9 + Math.sin(t + i) * .1));
        particles.forEach((p, i) => { const a = i * 2.399 + t; p.position.set(Math.cos(a) * (1.3 + i % 3 * .08), Math.sin(a) * 1.6, Math.sin(a * 2) * .2); });
        renderer.render(scene, camera);
        if (!disposed) frame = requestAnimationFrame(render);
      };
      frame = requestAnimationFrame(render);
      cleanup = () => {
        scene.traverse(o => { if (o instanceof T.Mesh) { o.geometry.dispose(); (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m.dispose()); } });
        renderer.dispose(); renderer.domElement.remove();
      };
    }).catch(() => { /* Accessible label remains available without WebGL. */ });
    return () => { disposed = true; cancelAnimationFrame(frame); cleanup(); };
  }, [open]);
  return <div className={`magic-portal ${open ? "open" : "closed"}`} aria-label={open ? "Чары разрушены, проход открыт" : "Барьер Волан-де-Морта между клетками 34 и 35"}><div ref={host}/><span>{open ? "Путь открыт" : "Чары Волан-де-Морта"}</span></div>;
}
