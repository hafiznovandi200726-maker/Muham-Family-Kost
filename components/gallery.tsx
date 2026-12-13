"use client";
import { useState } from "react";
import Image from "next/image";
import { ArrowLeft, ArrowRight, Building2 } from "lucide-react";

const photos = [
  { src: "/images/kos-5459.webp", alt: "Tampak depan Muham Family Kost", label: "TAMPAK DEPAN" },
  { src: "/images/kos-5458.webp", alt: "Bangunan kos berwarna hijau", label: "BANGUNAN KOS" },
  { src: "/images/kos-5457.webp", alt: "Pintu masuk dan bagian depan kos", label: "AREA MASUK" },
  { src: "/images/kos-5462.webp", alt: "Interior kamar kos dengan tempat tidur dan lemari", label: "INTERIOR KAMAR" },
  { src: "/images/kos-5463.webp", alt: "Interior kamar kos dengan kipas angin", label: "INTERIOR KAMAR" },
];

export default function Gallery({ name }: { name: string }) {
  const [index, setIndex] = useState(0);
  const photo = photos[index];
  const move = (step: number) =>
    setIndex((current) => (current + step + photos.length) % photos.length);

  return (
    <figure className="heroimg">
      <Image
        key={photo.src}
        src={photo.src}
        alt={photo.alt}
        fill
        sizes="(max-width:760px) 100vw, 48vw"
        priority={index === 0}
      />
      <figcaption aria-live="polite">
        <span className="picicon"><Building2 /></span>
        <div>
          <small>{photo.label}</small>
          <strong>{name}</strong>
        </div>
        <div className="gallery-controls" aria-label="Navigasi foto kos">
          <button className="imgindex" onClick={() => move(-1)} aria-label="Foto sebelumnya">
            <ArrowLeft size={16} />
          </button>
          <span className="imgcount">{index + 1} / {photos.length}</span>
          <button className="imgindex" onClick={() => move(1)} aria-label="Foto berikutnya">
            <ArrowRight size={16} />
          </button>
        </div>
      </figcaption>
    </figure>
  );
}
