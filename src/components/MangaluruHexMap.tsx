"use client";

/** Client-only Leaflet wrapper (react-leaflet reads `window` at import time). */

import dynamic from "next/dynamic";
import type { MangaluruHexMapProps } from "./MangaluruHexMapInner";

const ClientMap = dynamic(() => import("./MangaluruHexMapInner"), {
  ssr: false,
  loading: () => <div className="h-full w-full bg-slate-100" />,
});

export type { MangaluruHexMapProps } from "./MangaluruHexMapInner";

export default function MangaluruHexMap(props: MangaluruHexMapProps) {
  return <ClientMap {...props} />;
}
