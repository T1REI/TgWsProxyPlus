import { useLayoutEffect, useRef, useState } from "preact/hooks";
import type { Route, State } from "./bridge";

type Sample = { down: number; up: number };
type Format = { ru: boolean; bytes: (value: number) => string };
const columns = 48;

export function useTraffic(state: State) {
  const previous = useRef<State>();
  const [history, setHistory] = useState<Sample[]>([]);
  useLayoutEffect(() => {
    const last = previous.current;
    const elapsed = state.elapsed_ms - (last?.elapsed_ms ?? 0);
    const down = state.stats.down ?? 0;
    const up = state.stats.up ?? 0;
    if (
      !last?.ready ||
      !state.ready ||
      last.generation !== state.generation ||
      elapsed < 0 ||
      elapsed > 2500 ||
      down < last.stats.down ||
      up < last.stats.up
    ) {
      previous.current = state;
      setHistory([]);
      return;
    }
    if (elapsed < 800) return;
    previous.current = state;
    const sample = {
      down: ((down - (last.stats.down ?? 0)) * 1000) / elapsed,
      up: ((up - (last.stats.up ?? 0)) * 1000) / elapsed,
    };
    setHistory((points) => [...points.slice(1 - columns), sample]);
  }, [state]);
  return history;
}

export function Traffic({
  state,
  history,
  ru,
  bytes,
}: Format & { state: State; history: Sample[] }) {
  const peak = Math.max(
    1,
    ...history.flatMap((point) => [point.up, point.down]),
  );
  const current = history.at(-1);
  const flow = (key: keyof Sample, label: string, arrow: string) => {
    const rates = history.map((point) => point[key]);
    const glyphs = " .:+=#";
    return (
      <div class="flow" aria-label={label}>
        <strong>
          <span aria-hidden="true">{arrow} </span>
          {current ? bytes(current[key]) + (ru ? "/с" : "/s") : "—"}
        </strong>
        <svg aria-hidden="true" viewBox="0 0 336 33" preserveAspectRatio="none">
          <line x1="0" x2="336" y1="32" y2="32" />
          {[2, 1, 0].map((row) => (
            <text
              key={row}
              y={30 - row * 10}
              x="0"
              textLength="336"
              lengthAdjust="spacingAndGlyphs"
            >
              {rates
                .map((rate) => {
                  const height = Math.ceil((rate / peak) * 15);
                  return glyphs[Math.max(0, Math.min(5, height - row * 5))];
                })
                .join("")
                .padStart(columns)}
            </text>
          ))}
        </svg>
        <small>{bytes(state.stats[key] ?? 0)}</small>
      </div>
    );
  };
  return (
    <section
      class="traffic"
      aria-label={ru ? "Трафик сеанса" : "Session traffic"}
    >
      <header>
        <span>{ru ? "Скорость" : "Rate"}</span>
        <span>
          {ru ? "Соединения" : "Connections"}{" "}
          <b class="mono">
            {state.stats.active || 0} / {String(state.config.max_connections)}
          </b>
        </span>
        <span>{ru ? "За сеанс" : "Total"}</span>
      </header>
      {flow("down", ru ? "Получено" : "Downloaded", "↓")}
      {flow("up", ru ? "Отправлено" : "Uploaded", "↑")}
    </section>
  );
}

export function RouteTable({
  routes,
  ru,
  bytes,
}: Format & { routes: Route[] }) {
  const text = (russian: string, english: string) => (ru ? russian : english);
  const time = (ms: number) => (ms ? `${ms} ${text("мс", "ms")}` : "—");
  const status = (route: Route) => {
    if (route.retry_secs)
      return `${text("Пауза", "Retry")} ${route.retry_secs} ${text("с", "s")}`;
    if (route.active) return `${text("Активно", "Active")}: ${route.active}`;
    return route.successes
      ? text("Ожидание", "Idle")
      : text("Нет связи", "Failed");
  };
  return (
    <section class="panel">
      <div class="panel-heading">
        <h3>{text("Маршруты сеанса", "Session routes")}</h3>
        <span class="mono">{routes.length}</span>
      </div>
      {routes.length ? (
        <>
          <div class="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>{text("Маршрут", "Route")}</th>
                  <th>{text("Состояние", "Status")}</th>
                  <th>{text("Связь", "Setup")}</th>
                  <th>{text("Ответ", "First byte")}</th>
                  <th>{text("Приём", "Download")}</th>
                  <th>{text("Ошибки", "Errors")}</th>
                </tr>
              </thead>
              <tbody>
                {routes.map((route) => (
                  <tr
                    key={`${route.dc}-${route.test}-${route.media}-${route.kind}-${route.endpoint}`}
                  >
                    <td>
                      <strong>
                        DC{route.dc} · {route.kind}
                        {route.media ? " / media" : ""}
                        {route.test ? " / test" : ""}
                      </strong>
                      <small class="mono route-endpoint" title={route.endpoint}>
                        {route.endpoint}
                      </small>
                    </td>
                    <td>{status(route)}</td>
                    <td>{time(route.connect_ms)}</td>
                    <td>{time(route.first_ms)}</td>
                    <td>
                      {route.kib_s
                        ? bytes(route.kib_s * 1024) + text("/с", "/s")
                        : "—"}
                    </td>
                    <td>{route.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p class="footnote">
            {text(
              "Связь — установка соединения. Ответ — время от начала выбора маршрута до первого байта. Приём — средняя скорость активных передач.",
              "Setup measures connection time. First byte includes route selection. Download is averaged over active transfers.",
            )}
          </p>
        </>
      ) : (
        <p class="footnote">
          {text(
            "Здесь появятся результаты первых подключений Telegram.",
            "Connect Telegram to see route measurements.",
          )}
        </p>
      )}
    </section>
  );
}
