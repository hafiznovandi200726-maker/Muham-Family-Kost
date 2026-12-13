import { CalendarDays, Search, Clock3 } from "lucide-react";
import { today } from "@/lib/db";
export default function SearchBar({
  start = "",
  length = "1",
  tid = "1",
  unit = "tahun",
}: {
  start?: string;
  length?: string;
  tid?: string;
  unit?: string;
}) {
  return (
    <form action="/kamar" className="search">
      <input type="hidden" name="tipe" value={tid} />
      <label>
        <span>
          <CalendarDays />
          Tanggal masuk
        </span>
        <input
          aria-label="Tanggal masuk"
          type="date"
          name="mulai"
          min={today()}
          defaultValue={start || today()}
          required
        />
      </label>
      <label>
        <span>
          <Clock3 />
          Durasi sewa
        </span>
        <select name="durasi" defaultValue={length}>
          {Array.from({ length: unit === "tahun" ? 5 : 30 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1} {unit}
            </option>
          ))}
        </select>
      </label>
      <button className="btn">
        <Search size={17} />
        Cari kamar
      </button>
    </form>
  );
}
