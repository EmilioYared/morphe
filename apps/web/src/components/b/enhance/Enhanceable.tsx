"use client";

/**
 * Something on the page that can be enhanced: it carries `data-enhance`, so the ENHANCE layer finds
 * it under the pointer, and it hears the layer's `fb-enhance` event, which says how far to go. At
 * level one or more it shows its shape rendered (`EnhanceView`, loaded then and not before); at
 * zero, only itself. To make anything enhanceable, wrap it and say what tubes it is.
 */
import dynamic from "next/dynamic";
import { useEffect, useRef, useState, type ReactNode } from "react";

import type { ShaderSource } from "@vgpu/wgsl";

import type { Shape } from "@/lib/enhance";

export const ENHANCE_EVENT = "fb-enhance";
/** Sent when the enhanced view's code could not be fetched: the app changed under this page. */
export const ENHANCE_STALE = "fb-enhance-stale";

// Fetched the first time something is enhanced. If the app was rebuilt since this page was loaded,
// that file is gone: the page says so rather than doing nothing.
const EnhanceView = dynamic(
  () =>
    import("@/components/b/enhance/EnhanceView").catch(() => {
      window.dispatchEvent(new CustomEvent(ENHANCE_STALE));
      return { default: () => null };
    }),
  { ssr: false },
);

export function Enhanceable({ id, label, shape, scene, aspect, block, children, className }: {
  /** Which easter egg this is: the layer counts the different ones found. */
  id: string;
  label: string;
  /** What it is as tubes, or a scene of its own (a shader), at a width over height of `aspect`. */
  shape?: Shape;
  scene?: ShaderSource;
  aspect?: number;
  /** A block of the page (a figure, a panel) rather than something inline. */
  block?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const el = useRef<HTMLElement>(null);
  const [level, setLevel] = useState(0);

  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const on = (e: Event) => setLevel((e as CustomEvent<number>).detail);
    node.addEventListener(ENHANCE_EVENT, on);
    return () => node.removeEventListener(ENHANCE_EVENT, on);
  }, []);

  const Tag = block ? "div" : "span";
  const close = () => {
    setLevel(0);
    el.current?.setAttribute("data-enhance-level", "0");
  };

  return (
    <Tag ref={el as never} className={`fb-enhanceable${block ? " fb-enh-block" : ""}${className ? ` ${className}` : ""}`} data-enhance={id} data-enhance-label={label}>
      {children}
      {level > 0 && el.current && <EnhanceView anchor={el.current} level={level} shape={shape} scene={scene} aspect={aspect} label={label} onClose={close} />}
    </Tag>
  );
}
