"use client";
import { useState, useRef } from "react";
import { MessageCircle, Send, X } from "lucide-react";

type Message = { role: "user" | "assistant"; text: string };

export default function Chat() {
  const [open, set] = useState(false),
    [log, update] = useState<Message[]>([
      {
        role: "assistant",
        text: "Hai! 👋 Aku bisa bantu cari info kos. Mau tahu soal harga, fasilitas, atau kamar yang tersedia?",
      },
    ]),
    [busy, wait] = useState(false);
  const ref = useRef<HTMLInputElement>(null);
  return (
    <aside className="chat">
      {open && (
        <section className="chatbox">
          <h3>Asisten Muham Family Kost</h3>
          <p>Tanya soal kos—aku bantu carikan infonya 😊</p>
          <div className="messages" aria-live="polite">
            {log.map((message, i) => (
              <p
                key={i}
                className={message.role === "assistant" ? "answer" : ""}
              >
                {message.text}
              </p>
            ))}
            {busy && <p className="answer">Sebentar ya, aku cek dulu… ✨</p>}
          </div>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const q = ref.current?.value.trim();
              if (!q || busy) return;
              ref.current!.value = "";
              update((v) => [...v, { role: "user", text: q }]);
              wait(true);
              try {
                const r = await fetch("/api/chat", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ q }),
                });
                const result = await r.json();
                if (!r.ok)
                  throw Error(result.error || "Asisten sedang sulit dihubungi.");
                update((v) => [
                  ...v,
                  { role: "assistant", text: result.answer },
                ]);
              } catch (error) {
                update((v) => [
                  ...v,
                  {
                    role: "assistant",
                    text:
                      error instanceof Error
                        ? error.message
                        : "Koneksi terputus. Coba lagi ya.",
                  },
                ]);
              } finally {
                wait(false);
              }
            }}
          >
            <input
              ref={ref}
              aria-label="Pesan untuk asisten"
              placeholder="Tulis pertanyaan…"
              maxLength={500}
              required
            />
            <button disabled={busy} aria-label="Kirim pesan">
              <Send size={17} />
            </button>
          </form>
        </section>
      )}
      <button
        type="button"
        className="btn chatbtn"
        aria-expanded={open}
        onClick={() => set(!open)}
      >
        {open ? <X size={19} /> : <MessageCircle size={19} />}Asisten Kos
      </button>
    </aside>
  );
}
