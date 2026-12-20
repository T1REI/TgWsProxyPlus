import { useEffect, useRef, useState } from "preact/hooks";

const still = `          .:+##+:.                 .::.
       .:+-      -+:.           .:+-  -+:.
..::++=-            -++::...:++-         -=++::..
      -+:.          .:+-   -+:.
         -++:....:++-         -++:..::++-`;

interface SignalProps {
  ru: boolean;
  paused: boolean;
  toggle: () => void;
}

export default function Signal({ ru, paused, toggle }: SignalProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const surface = canvas.current!;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let dispose: (() => void) | undefined;
    let cancelled = false;
    const update = async () => {
      dispose?.();
      dispose = undefined;
      setAvailable(false);
      if (motion.matches || paused || document.hidden) return;
      try {
        const { drawSignal } = await import("./signal-renderer");
        if (cancelled || motion.matches || document.hidden || dispose) return;
        dispose = drawSignal(surface);
        setAvailable(Boolean(dispose));
      } catch {
        setAvailable(false);
      }
    };
    const lost = (event: Event) => {
      event.preventDefault();
      dispose?.();
      dispose = undefined;
      setAvailable(false);
    };
    void update();
    surface.addEventListener("webglcontextlost", lost);
    surface.addEventListener("webglcontextrestored", update);
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      cancelled = true;
      dispose?.();
      surface.removeEventListener("webglcontextlost", lost);
      surface.removeEventListener("webglcontextrestored", update);
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [paused]);

  const label = paused
    ? ru
      ? "Включить анимацию"
      : "Play animation"
    : ru
      ? "Остановить анимацию"
      : "Stop animation";
  return (
    <div class="signal">
      {!available && <pre aria-hidden="true">{still}</pre>}
      <canvas
        ref={canvas}
        width="300"
        height="54"
        hidden={!available}
        aria-hidden="true"
      />
      {(available || paused) && (
        <button title={label} aria-label={label} onClick={toggle}>
          {paused ? "▶" : "Ⅱ"}
        </button>
      )}
    </div>
  );
}
