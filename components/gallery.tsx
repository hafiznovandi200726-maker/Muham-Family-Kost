"use client";
import { useRef, useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Building2 } from "lucide-react";

export type GalleryPhoto = {
  src: string;
  alt: string;
  label: string;
  name?: string;
};

const defaultPhotos: GalleryPhoto[] = [
  { src: "/images/kos-5459.webp", alt: "Tampak depan Muham Family Kost", label: "TAMPAK DEPAN" },
  { src: "/images/kos-5458.webp", alt: "Bangunan kos berwarna hijau", label: "BANGUNAN KOS" },
  { src: "/images/kos-5457.webp", alt: "Pintu masuk dan bagian depan kos", label: "AREA MASUK" },
  { src: "/images/kos-5462.webp", alt: "Interior kamar kos dengan tempat tidur dan lemari", label: "INTERIOR KAMAR" },
  { src: "/images/kos-5463.webp", alt: "Interior kamar kos dengan kipas angin", label: "INTERIOR KAMAR" },
];

export default function Gallery({
  name,
  items,
}: {
  name: string;
  items?: GalleryPhoto[];
}) {
  const photos = items && items.length > 0 ? items : defaultPhotos;
  const [index, setIndex] = useState(0);
  const startX = useRef<number | null>(null);
  const safeIndex = index < photos.length ? index : 0;
  const photo = photos[safeIndex];
  const move = (step: number) =>
    setIndex((current) => (current + step + photos.length) % photos.length);

  const onDragStart = (clientX: number, target: EventTarget | null) => {
    if (target instanceof Element && target.closest(".gallery-controls")) return;
    startX.current = clientX;
  };

  const onDragEnd = (clientX: number) => {
    if (startX.current === null) return;
    const delta = clientX - startX.current;
    startX.current = null;
    if (Math.abs(delta) >= 30) {
      move(delta < 0 ? 1 : -1);
    }
  };

  return (
    <figure
      className="heroimg"
      onPointerDown={(e) => {
        if (e.pointerType !== "touch") onDragStart(e.clientX, e.target);
      }}
      onPointerUp={(e) => {
        if (e.pointerType !== "touch") onDragEnd(e.clientX);
      }}
      onPointerCancel={() => {
        startX.current = null;
      }}
      onTouchStart={(e) => {
        if (e.touches.length === 1) {
          onDragStart(e.touches[0].clientX, e.target);
        }
      }}
      onTouchEnd={(e) => {
        if (e.changedTouches.length === 1) {
          onDragEnd(e.changedTouches[0].clientX);
        }
      }}
    >
      {photos.map((item, i) => (
        <Image
          key={item.src + "-" + i}
          src={item.src}
          alt={item.alt}
          fill
          sizes="(max-width:760px) 100vw, 48vw"
          priority={i === 0}
          loading="eager"
          unoptimized={item.src.startsWith("/api/")}
          className={i === safeIndex ? "active" : undefined}
          draggable={false}
          aria-hidden={i !== safeIndex}
        />
      ))}
      <figcaption aria-live="polite">
        <span className="picicon"><Building2 /></span>
        <div>
          <small>{photo.label}</small>
          <strong>{photo.name || name}</strong>
        </div>
        <div className="gallery-controls" aria-label="Navigasi foto kos">
          <button
            type="button"
            className="imgindex"
            onClick={(e) => {
              e.stopPropagation();
              move(-1);
            }}
            aria-label="Foto sebelumnya"
          >
            <ArrowLeft size={16} />
          </button>
          <span className="imgcount">{safeIndex + 1} / {photos.length}</span>
          <button
            type="button"
            className="imgindex"
            onClick={(e) => {
              e.stopPropagation();
              move(1);
            }}
            aria-label="Foto berikutnya"
          >
            <ArrowRight size={16} />
          </button>
        </div>
      </figcaption>
    </figure>
  );
}
