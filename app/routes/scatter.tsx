import type { Route } from "./+types/scatter";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router";
import * as d3 from "d3";

import { loadEmissions, type CountrySeries } from "~/lib/emissions";
import { loadWorldBank, type WbSeries } from "~/lib/worldBank";
import { useVisualizationSize } from "~/lib/useVisualizationSize";

// Vite "work-around" for react fast refresh to re-render d3 useEffect on source changes.
if (import.meta.hot) {
  import.meta.hot.invalidate();
}

export function meta(_args: Route.MetaArgs) {
  return [{ title: "Scatterplot - InfoViz G17" }];
}

type ScatterDatum = {
  iso3: string;
  country: string;
  year: number;
  gdpPerCapita: number | null;
  co2PerCapita: number;
  population: number;
  renewableShare: number | null;
  internetUsers: number | null;
  lifeExpectancy: number | null;
  giniIndex: number | null;
  populationDensity: number | null;
};

const NEUTRAL_COLOR = "#3f3f46";

const NAME_FIXES: Record<string, string> = {
  "United States": "USA",
  "Russian Federation": "Russia",
  "Iran, Islamic Rep.": "Iran",
  "Korea, Rep.": "South Korea",
  "Egypt, Arab Rep.": "Egypt",
  "Congo, Rep.": "Congo",
  "Congo, Dem. Rep.": "Democratic Republic of the Congo",
  "Cote d'Ivoire": "Côte d'Ivoire",
  "Venezuela, RB": "Venezuela",
  "Cabo Verde": "Cape Verde",
  "Faroe Islands": "Faeroe Islands",
  Czechia: "Czech Republic",
  "Gambia, The": "Gambia",
  "Bahamas, The": "Bahamas",
};

function normalizeName(name: string) {
  return name.trim().toLowerCase();
}

function resolveIso3(
  wbName: string,
  emissionByName: Map<string, CountrySeries>,
  emissionByIso: Map<string, CountrySeries>
): string | null {
  const direct = emissionByName.get(normalizeName(wbName));
  if (direct) return direct.iso3;

  const fixEntry = Object.entries(NAME_FIXES).find(
    ([k]) => normalizeName(k) === normalizeName(wbName)
  );
  if (fixEntry) {
    const [, target] = fixEntry;
    if (target.length === 3 && emissionByIso.has(target)) {
      return target;
    }
    const fromName = emissionByName.get(normalizeName(target));
    if (fromName) return fromName.iso3;
  }

  return null;
}

function buildScatterData(
  emissionsData: CountrySeries[],
  worldBankData: WbSeries[],
  year: number
): ScatterDatum[] {
  const emissionByIso = new Map(emissionsData.map((c) => [c.iso3, c]));
  const emissionByName = new Map(
    emissionsData.map((c) => [normalizeName(c.country), c])
  );

  const data: ScatterDatum[] = [];

  for (const wb of worldBankData) {
    const iso3 = resolveIso3(wb.country, emissionByName, emissionByIso);
    if (!iso3) continue;

    const wbPoint = wb.points.find((p) => p.year === year);
    if (!wbPoint) continue;

    const emSeries = emissionByIso.get(iso3);
    const emPoint = emSeries?.points.find((p) => p.year === year);
    if (!emSeries || !emPoint) continue;

    const population = wbPoint.population ?? null;
    const gdp = wbPoint.gdp ?? null;
    const gdpPerCapita =
      population && population > 0 && gdp && gdp > 0 ? gdp / population : null;

    if (!population || population <= 0) continue;
    if (!Number.isFinite(emPoint.perCapita)) continue;

    data.push({
      iso3,
      country: emSeries.country,
      year,
      gdpPerCapita,
      co2PerCapita: emPoint.perCapita,
      population,
      renewableShare: wbPoint.renewableShare,
      internetUsers: wbPoint.internetUsers,
      lifeExpectancy: wbPoint.lifeExpectancy,
      giniIndex: wbPoint.giniIndex,
      populationDensity: wbPoint.populationDensity,
    });
  }

  return data;
}

export default function ScatterPage() {
  const chartRef = useRef<HTMLDivElement>(null);
  const { size } = useVisualizationSize(chartRef);
  const navigate = useNavigate();

  const [emissionsData, setEmissionsData] = useState<CountrySeries[]>([]);
  const [worldBankData, setWorldBankData] = useState<WbSeries[]>([]);
  const [emLoading, setEmLoading] = useState(true);
  const [wbLoading, setWbLoading] = useState(true);

  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedIso, setSelectedIso] = useState<string[]>([]);
  const [xMetric, setXMetric] = useState<
    | "gdpPerCapita"
    | "population"
    | "internetUsers"
    | "renewables"
    | "lifeExpectancy"
    | "giniIndex"
    | "populationDensity"
  >("gdpPerCapita");

  const isoToName = useMemo(() => {
    const map = new Map<string, string>();
    emissionsData.forEach((c) => map.set(c.iso3, c.country));
    return map;
  }, [emissionsData]);

  const X_OPTIONS: {
    value: ScatterPage["xMetric"];
    label: string;
    formatter: (v: number) => string;
    useLog: boolean;
    accessor: (d: ScatterDatum) => number | null;
  }[] = [
    {
      value: "gdpPerCapita",
      label: "GDP per capita (USD)",
      formatter: (v) => `$${d3.format(",.0f")(v)}`,
      useLog: true,
      accessor: (d) => d.gdpPerCapita,
    },
    {
      value: "population",
      label: "Population",
      formatter: (v) => d3.format(",.0f")(v),
      useLog: true,
      accessor: (d) => d.population,
    },
    {
      value: "internetUsers",
      label: "Internet users (%)",
      formatter: (v) => `${v.toFixed(1)}%`,
      useLog: false,
      accessor: (d) => d.internetUsers,
    },
    {
      value: "renewables",
      label: "Renewable energy (%)",
      formatter: (v) => `${v.toFixed(1)}%`,
      useLog: false,
      accessor: (d) => d.renewableShare,
    },
    {
      value: "lifeExpectancy",
      label: "Life expectancy",
      formatter: (v) => v.toFixed(1),
      useLog: false,
      accessor: (d) => d.lifeExpectancy,
    },
    {
      value: "giniIndex",
      label: "Gini index",
      formatter: (v) => v.toFixed(1),
      useLog: false,
      accessor: (d) => d.giniIndex,
    },
    {
      value: "populationDensity",
      label: "Population density",
      formatter: (v) => d3.format(",.0f")(v),
      useLog: false,
      accessor: (d) => d.populationDensity,
    },
  ];

  const selectedDisplay = selectedIso
    .map((iso) => isoToName.get(iso) ?? iso)
    .join(", ");

  const toggleSelection = (iso: string) => {
    setSelectedIso((prev) => {
      const next = [...prev];
      const idx = next.indexOf(iso);
      if (idx >= 0) {
        next.splice(idx, 1);
        return next;
      }
      if (next.length < 2) {
        next.push(iso);
        return next;
      }
      // replace oldest (index 0)
      next.shift();
      next.push(iso);
      return next;
    });
  };

  useEffect(() => {
    loadEmissions().then((em) => {
      setEmissionsData(em);
      setEmLoading(false);
    });
    loadWorldBank().then((wb) => {
      setWorldBankData(wb);
      setWbLoading(false);
    });
  }, []);

  const yearRange = useMemo(() => {
    if (!emissionsData.length || !worldBankData.length) return null;

    const emYears = emissionsData
      .flatMap((c) => c.points.map((p) => p.year))
      .filter((y) => y <= 2020);
    const wbYears = worldBankData
      .flatMap((w) => w.points.map((p) => p.year))
      .filter((y) => y <= 2020);

    const min = Math.max(
      d3.min(emYears) ?? 1950,
      d3.min(wbYears) ?? 1950,
      1950
    );
    const max = Math.min(
      d3.max(emYears) ?? 2020,
      d3.max(wbYears) ?? 2020,
      2020
    );

    return min > max ? null : { min, max };
  }, [emissionsData, worldBankData]);

  useEffect(() => {
    if (selectedYear !== null) return;
    if (emLoading || wbLoading) return;
    if (!yearRange) return;
    setSelectedYear(Math.min(yearRange.max, 2020));
  }, [emLoading, wbLoading, yearRange, selectedYear]);

  const scatterData = useMemo(() => {
    if (selectedYear === null) return [];
    return buildScatterData(emissionsData, worldBankData, selectedYear);
  }, [emissionsData, worldBankData, selectedYear]);

  const renewableScale = useMemo(() => {
    const renewableValues = scatterData
      .map((d) => d.renewableShare)
      .filter((v): v is number => v !== null && Number.isFinite(v));

    const maxVal = (d3.max(renewableValues) ?? 60) || 60;
    const domain: [number, number] = [0, maxVal];

    const colorScale = d3
      .scaleSequential(d3.interpolateLab("#f7fbff", "#08306b"))
      .domain(domain);

    return { colorScale, domain };
  }, [scatterData]);

  const legendGradient = useMemo(() => {
    const [d0, d1] = renewableScale.domain;
    const steps = 12;
    const stops = Array.from({ length: steps }, (_, i) => {
      const t = i / (steps - 1);
      const value = d0 + (d1 - d0) * t;
      return `${renewableScale.colorScale(value)} ${Math.round(t * 100)}%`;
    });
    return `linear-gradient(90deg, ${stops.join(", ")})`;
  }, [renewableScale]);

  useEffect(() => {
    if (!chartRef.current) return;
    if (!size.width || !size.height) return;
    if (selectedYear === null) return;

    d3.select(chartRef.current).selectAll("svg").remove();
    d3.select(chartRef.current).selectAll(".chart-tooltip").remove();

    const svg = d3
      .select(chartRef.current)
      .append("svg")
      .attr("width", size.width)
      .attr("height", size.height);

    const margin = { top: 28, right: 32, bottom: 64, left: 88 };
    const width = size.width - margin.left - margin.right;
    const height = size.height - margin.top - margin.bottom;

    if (width <= 0 || height <= 0) return;

    const g = svg.append("g").attr("transform", `translate(${margin.left},${margin.top})`);

    const xOption = X_OPTIONS.find((o) => o.value === xMetric)!;
    const plotData = scatterData.filter((d) => {
      const v = xOption.accessor(d);
      if (v === null || !Number.isFinite(v)) return false;
      if (xOption.useLog && v <= 0) return false;
      return true;
    });

    if (plotData.length === 0) {
      g.append("text")
        .attr("x", width / 2)
        .attr("y", height / 2)
        .attr("text-anchor", "middle")
        .attr("fill", "var(--color-zinc-500)")
        .text("No data available for this selection.");
      return;
    }

    const xValues = plotData
      .map((d) => xOption.accessor(d) as number)
      .filter((v) => Number.isFinite(v));
    const xMinRaw = d3.min(xValues) ?? 0;
    const xMaxRaw = d3.max(xValues) ?? 1;
    const xPadding = xOption.useLog ? 1 : (xMaxRaw - xMinRaw) * 0.05;
    const xMin = xOption.useLog ? Math.max(xMinRaw * 0.8, 1e-6) : xMinRaw - xPadding;
    const xMax = xOption.useLog
      ? Math.max(xMaxRaw * 1.1, xMin * 1.2)
      : xMaxRaw + xPadding;

    const xScale = xOption.useLog
      ? d3.scaleLog().domain([xMin, xMax]).range([0, width]).clamp(true)
      : d3.scaleLinear().domain([xMin, xMax]).range([0, width]).nice();

    const yScale = d3
      .scaleLinear()
      .domain([0, (d3.max(plotData, (d) => d.co2PerCapita) ?? 0) * 1.1 || 1])
      .range([height, 0])
      .nice();

    const sizeScale = d3
      .scaleSqrt()
      .domain([
        Math.max(d3.min(plotData, (d) => d.population) ?? 1, 1),
        d3.max(plotData, (d) => d.population) ?? 1,
      ])
      .range([3, 18]);

    const { colorScale } = renewableScale;

    const xAxis = xOption.useLog
      ? d3.axisBottom(xScale).ticks(8, "~s")
      : d3.axisBottom(xScale).ticks(8);
    const yAxis = d3.axisLeft(yScale).ticks(8).tickFormat((d) => `${d}`);

    g.append("g")
      .attr("transform", `translate(0,${height})`)
      .call(xAxis)
      .call((axis) => axis.selectAll("text").attr("fill", "var(--color-zinc-300)"))
      .call((axis) => axis.selectAll("line").attr("stroke", "var(--color-zinc-700)"))
      .call((axis) => axis.selectAll("path").attr("stroke", "var(--color-zinc-700)"));

    g.append("g")
      .call(yAxis)
      .call((axis) => axis.selectAll("text").attr("fill", "var(--color-zinc-300)"))
      .call((axis) => axis.selectAll("line").attr("stroke", "var(--color-zinc-800)"))
      .call((axis) => axis.selectAll("path").attr("stroke", "var(--color-zinc-700)"));

    g.append("text")
      .attr("x", width / 2)
      .attr("y", height + 44)
      .attr("text-anchor", "middle")
      .attr("fill", "var(--color-zinc-200)")
      .text(xOption.useLog ? `${xOption.label} (log scale)` : xOption.label);

    g.append("text")
      .attr("transform", "rotate(-90)")
      .attr("x", -height / 2)
      .attr("y", -60)
      .attr("text-anchor", "middle")
      .attr("fill", "var(--color-zinc-200)")
      .text("CO₂ per capita (t/person)");

    const tooltip = d3
      .select(chartRef.current)
      .append("div")
      .attr("class", "chart-tooltip")
      .style("position", "absolute")
      .style("pointer-events", "none")
      .style("background", "rgba(24,24,27,0.92)")
      .style("border", "1px solid var(--color-zinc-800)")
      .style("border-radius", "10px")
      .style("padding", "10px")
      .style("color", "var(--color-zinc-50)")
      .style("font-size", "12px")
      .style("box-shadow", "0 10px 30px rgba(0,0,0,0.4)")
      .style("z-index", "10")
      .style("opacity", 0);

    const selectedSet = new Set(selectedIso);
    const hasSelection = selectedSet.size > 0;

    const nodes = g
      .append("g")
      .selectAll("circle")
      .data(plotData, (d) => (d as ScatterDatum).iso3)
      .join("circle")
      .attr("cx", (d) => xScale(xOption.accessor(d) as number))
      .attr("cy", (d) => yScale(d.co2PerCapita))
      .attr("r", (d) => sizeScale(d.population))
      .attr("fill", (d) =>
        d.renewableShare === null ? NEUTRAL_COLOR : colorScale(d.renewableShare)
      )
      .attr("fill-opacity", (d) =>
        hasSelection && !selectedSet.has(d.iso3) ? 0.35 : 0.9
      )
      .attr("stroke", (d) =>
        selectedSet.has(d.iso3) ? "#fb923c" : "rgba(255,255,255,0.15)"
      )
      .attr("stroke-width", (d) => (selectedSet.has(d.iso3) ? 2.4 : 1.2))
      .style("cursor", "pointer")
      .on("mouseenter", (event, d) => {
        const [px, py] = d3.pointer(event, document.body);
        const offset = 8;
        const x = px + offset;
        const y = py + offset;
        const xVal = xOption.accessor(d);
        tooltip
          .style("opacity", 1)
          .style("left", `${x}px`)
          .style("top", `${y}px`)
          .html(`
            <div class="flex flex-col gap-1">
              <div class="font-semibold">${d.country} (${d.iso3})</div>
              <div class="text-zinc-400 text-[11px]">Year: ${d.year}</div>
              <div>CO₂ per capita: ${d.co2PerCapita.toFixed(2)} t</div>
              <div>X: ${xOption.label} = ${
                xVal === null || !Number.isFinite(xVal)
                  ? "n/a"
                  : xOption.formatter(xVal)
              }</div>
              <div>GDP per capita: ${
                d.gdpPerCapita === null ? "n/a" : `$${d3.format(",.0f")(d.gdpPerCapita)}`
              }</div>
              <div>Population: ${d3.format(",.0f")(d.population)}</div>
              <div>Renewables: ${
                d.renewableShare === null ? "n/a" : `${d.renewableShare.toFixed(1)}%`
              }</div>
            </div>
          `);
      })
      .on("mousemove", (event) => {
        const [px, py] = d3.pointer(event, document.body);
        const offset = -20;
        tooltip.style("left", `${px + offset}px`).style("top", `${py + offset - 100}px`);
      })
      .on("mouseleave", () => {
        tooltip.style("opacity", 0);
      })
      .on("click", (_event, d) => {
        toggleSelection(d.iso3);
      });

    nodes.raise();

    svg
      .append("text")
      .attr("x", margin.left)
      .attr("y", margin.top - 10)
      .attr("fill", "var(--color-zinc-400)")
      .attr("font-size", 12)
      .text(`Countries plotted: ${plotData.length}`);
  }, [size, scatterData, selectedYear, selectedIso, xMetric]);

  return (
    <div className="h-screen w-screen p-8 flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <p className="w-full p-4 bg-zinc-900 rounded-xl border border-zinc-800">
          GDP vs CO₂ Per Capita Scatterplot
        </p>
        <div className="flex gap-2">
          <a
            href="/"
            className="min-w-fit h-full flex items-center px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-sm text-zinc-300 transition-colors"
          >
            Comparison
          </a>
          <a
            href="/map"
            className="min-w-fit h-full flex items-center px-4 py-2 bg-zinc-800 hover:bg-zinc-700 rounded-xl text-sm text-zinc-300 transition-colors"
          >
            World Map
          </a>
        </div>
      </div>

      <div className="flex-1 grid grid-cols-[minmax(0,1fr)_280px] gap-4 min-h-0">
        <div
          ref={chartRef}
          className="relative w-full h-full min-h-0 rounded-xl border border-zinc-900 hover:border-zinc-800 transition-all bg-zinc-950"
        >
          <div className="pointer-events-none absolute top-3 right-3 flex flex-col gap-2 bg-zinc-900/80 border border-zinc-800 rounded-lg px-3 py-2 text-xs text-zinc-300 shadow-lg">
            <span className="text-[11px] text-zinc-400">
              Renewable energy consumption (%)
            </span>
            <div className="flex flex-col gap-1">
              <div
                className="h-3 w-48 rounded-sm"
                style={{ backgroundImage: legendGradient }}
              />
              <div className="flex justify-between w-48 text-[10px] text-zinc-500">
                <span>{renewableScale.domain[0].toFixed(0)}%</span>
                <span>{renewableScale.domain[1].toFixed(0)}%</span>
              </div>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-zinc-400">
              <span
                className="inline-block w-3 h-3 rounded-sm"
                style={{ background: NEUTRAL_COLOR }}
              />
              <span>No data</span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-4">
          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex flex-col gap-3">
            <label className="text-xs text-zinc-400">
              Year:{" "}
              <span className="text-zinc-200 font-medium">
                {selectedYear ?? "—"}
              </span>
            </label>
            <input
              type="range"
              min={yearRange?.min ?? 1950}
              max={yearRange?.max ?? 2020}
              value={selectedYear ?? yearRange?.max ?? 2020}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="w-full accent-rose-500"
              disabled={!yearRange}
            />
            <div className="flex justify-between text-xs text-zinc-500">
              <span>{yearRange?.min ?? "…"}</span>
              <span>{yearRange?.max ?? "…"}</span>
            </div>
            <div className="flex flex-col gap-1">
              <label className="text-xs text-zinc-400">X axis</label>
              <select
                className="bg-zinc-950 border border-zinc-700 rounded-md p-2 text-sm"
                value={xMetric}
                onChange={(e) =>
                  setXMetric(e.target.value as ScatterPage["xMetric"])
                }
              >
                {X_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <p className="text-xs text-zinc-400">
              Selected: <span className="text-zinc-100">{selectedIso.length}</span>
            </p>
            <button
              type="button"
              onClick={() => setSelectedIso([])}
              disabled={selectedIso.length === 0}
              className="self-start px-3 py-2 text-xs rounded-lg border border-zinc-700 bg-zinc-800 text-zinc-200 disabled:opacity-40 disabled:cursor-not-allowed hover:bg-zinc-700 transition-colors"
            >
              Clear selection
            </button>
            {selectedDisplay && (
              <p className="text-[11px] text-zinc-400">
                {selectedDisplay}
              </p>
            )}
            <button
              type="button"
              disabled={selectedIso.length !== 2}
              onClick={() => {
                if (selectedIso.length !== 2) return;
                const [a, b] = selectedIso;
                const params = new URLSearchParams({ countryA: a, countryB: b });
                navigate(`/?${params.toString()}`);
              }}
              className="w-full px-3 py-2 text-xs rounded-lg border border-rose-600 text-rose-100 bg-rose-700/30 hover:bg-rose-700/50 transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Compare selected
            </button>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 flex flex-col gap-2 text-sm text-zinc-300">
            <p className="text-xs text-zinc-400 uppercase tracking-wide">
              Encodings
            </p>
            <p>x: GDP per capita (log)</p>
            <p>y: CO₂ per capita</p>
            <p>Size: population</p>
            <p>Color: renewable energy share</p>
          </div>

          <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 text-xs text-zinc-400 flex flex-col gap-1">
            <p>
              {emLoading || wbLoading
                ? "Loading datasets…"
                : `Loaded ${emissionsData.length} emissions series & ${worldBankData.length} WB series.`}
            </p>
            <p className="text-zinc-500">
              Click a point to toggle selection; hover to inspect values.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
