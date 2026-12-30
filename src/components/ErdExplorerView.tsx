import { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import type { ErdResponse } from '../types';

interface ErdExplorerViewProps {
  erd: ErdResponse;
}

export function ErdExplorerView({ erd }: ErdExplorerViewProps) {
  const [selectedDomain, setSelectedDomain] = useState<string>('ALL');
  const [selectedEntityName, setSelectedEntityName] = useState<string>('leads');
  const [showMermaid, setShowMermaid] = useState(false);
  const [copied, setCopied] = useState(false);

  const visibleEntities = useMemo(() => {
    if (selectedDomain === 'ALL') return erd.entities;
    return erd.entities.filter((e) => e.domain === selectedDomain);
  }, [erd.entities, selectedDomain]);

  const selectedEntity = useMemo(
    () => erd.entities.find((e) => e.name === selectedEntityName) || erd.entities[0],
    [erd.entities, selectedEntityName]
  );

  const connectedRelationships = useMemo(() => {
    if (!selectedEntity) return [];
    return erd.relationships.filter(
      (r) => r.parent === selectedEntity.name || r.child === selectedEntity.name
    );
  }, [erd.relationships, selectedEntity]);

  const domainBounds = useMemo(() => {
    const map = new Map<string, number[]>();
    for (const e of erd.entities) {
      map.set(e.domain, [...(map.get(e.domain) || []), e.x]);
    }
    return Array.from(map.entries()).map(([domain, xs]) => ({
      domain,
      x: Math.min(...xs),
    }));
  }, [erd.entities]);

  const handleCopyMermaid = async () => {
    try {
      await navigator.clipboard.writeText(erd.mermaid);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Entity Relationship Diagram &amp; Schema Catalogue
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            All {erd.entities.length} DealKarta collections mapped across {erd.service_boundaries.length} service boundaries with MongoDB/Mongoose indexes and PostgreSQL constraints.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setShowMermaid((v) => !v)}
            className="whitespace-nowrap rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50"
          >
            {showMermaid ? 'Hide Mermaid Source' : 'View Mermaid Source'}
          </button>
          <button
            type="button"
            onClick={handleCopyMermaid}
            className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-[#EE2A24] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#C81E19]"
          >
            {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'Copy Mermaid'}</span>
          </button>
        </div>
      </div>

      {showMermaid && (
        <pre className="overflow-x-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100">
          {erd.mermaid}
        </pre>
      )}

      {/* Service boundary filter bar */}
      <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
        <button
          type="button"
          onClick={() => setSelectedDomain('ALL')}
          className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
            selectedDomain === 'ALL'
              ? 'bg-white text-slate-900 shadow-sm'
              : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          All Boundaries ({erd.entities.length})
        </button>
        {erd.service_boundaries.map((sb) => (
          <button
            key={sb}
            type="button"
            onClick={() => setSelectedDomain(sb)}
            className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              selectedDomain === sb
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {sb}
          </button>
        ))}
      </div>

      {/* Interactive SVG ERD Canvas */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white xl:col-span-8">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 text-xs text-slate-500">
            <span>Interactive core diagram — select any node to inspect fields &amp; relationships</span>
            <span className="font-mono tabular-nums">
              {erd.db_mode === 'postgresql'
                ? 'PostgreSQL / Drizzle ORM'
                : erd.db_mode === 'mongodb'
                ? 'Mongoose / MongoDB'
                : 'Local Schema Store'}
            </span>
          </div>
          <svg
            viewBox="0 0 1580 820"
            className="h-[520px] w-full min-w-[960px] bg-slate-50/60"
            role="img"
            aria-label="DealKarta Entity Relationship Diagram"
          >
            {/* Column labels */}
            {domainBounds.map((db) => (
              <text
                key={db.domain}
                x={db.x + 92}
                y={34}
                textAnchor="middle"
                className="fill-slate-500 text-[11px] font-semibold"
              >
                {db.domain}
              </text>
            ))}

            {/* Relationship connectors */}
            {erd.relationships.map((rel, i) => {
              const p = erd.entities.find((e) => e.name === rel.parent);
              const c = erd.entities.find((e) => e.name === rel.child);
              if (!p || !c) return null;
              const isHighlighted =
                selectedEntity &&
                (rel.parent === selectedEntity.name || rel.child === selectedEntity.name);
              const x1 = p.x + 92;
              const y1 = p.y + 34;
              const x2 = c.x + 92;
              const y2 = c.y + 34;
              return (
                <path
                  key={`${rel.parent}-${rel.child}-${i}`}
                  d={`M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${(x1 + x2) / 2} ${y2}, ${x2} ${y2}`}
                  fill="none"
                  stroke={isHighlighted ? '#0f172a' : '#cbd5e1'}
                  strokeWidth={isHighlighted ? 2.2 : 1.1}
                  opacity={isHighlighted ? 1 : 0.65}
                />
              );
            })}

            {/* Entity nodes */}
            {erd.entities.map((entity) => {
              const active = selectedEntity?.name === entity.name;
              const inFilter = selectedDomain === 'ALL' || entity.domain === selectedDomain;
              return (
                <g
                  key={entity.name}
                  transform={`translate(${entity.x}, ${entity.y})`}
                  onClick={() => setSelectedEntityName(entity.name)}
                  style={{ cursor: 'pointer', opacity: inFilter ? 1 : 0.25 }}
                >
                  <rect
                    width={184}
                    height={68}
                    rx={8}
                    fill={active ? '#0f172a' : '#ffffff'}
                    stroke={active ? '#0f172a' : entity.immutable || entity.append_only ? '#475569' : '#cbd5e1'}
                    strokeWidth={active ? 2 : 1}
                  />
                  <text
                    x={12}
                    y={26}
                    className={`font-mono text-[11px] font-semibold ${
                      active ? 'fill-white' : 'fill-slate-900'
                    }`}
                  >
                    {entity.name}
                  </text>
                  <text
                    x={12}
                    y={46}
                    className={`text-[10px] ${active ? 'fill-slate-300' : 'fill-slate-500'}`}
                  >
                    {entity.immutable
                      ? 'Immutable version'
                      : entity.append_only
                      ? 'Append-only log'
                      : entity.domain}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>

        {/* Selected entity inspector */}
        <aside className="rounded-xl border border-slate-200 bg-white p-5 xl:col-span-4">
          {selectedEntity && (
            <div className="space-y-4">
              <div>
                <p className="text-xs text-slate-500">
                  {selectedEntity.domain}
                  {selectedEntity.immutable ? ' · Immutable' : ''}
                  {selectedEntity.append_only ? ' · Append-only' : ''}
                </p>
                <h2 className="mt-1 font-mono text-lg font-semibold text-slate-900">
                  {selectedEntity.name}
                </h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                  {selectedEntity.purpose}
                </p>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">Key Fields</p>
                <p className="mt-1 font-mono text-xs leading-relaxed text-slate-800">
                  {selectedEntity.key_fields}
                </p>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">MongoDB / Mongoose Notes</p>
                <p className="mt-1 text-xs leading-relaxed text-slate-700">
                  {selectedEntity.mongo_notes}
                </p>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">Constraints &amp; Indexes</p>
                <ul className="mt-1.5 space-y-1">
                  {selectedEntity.constraints.map((c) => (
                    <li key={c} className="font-mono text-xs text-slate-700">
                      {c}
                    </li>
                  ))}
                </ul>
              </div>

              <div className="border-t border-slate-100 pt-3">
                <p className="text-xs font-medium text-slate-500">
                  Relationships ({connectedRelationships.length})
                </p>
                {connectedRelationships.length === 0 ? (
                  <p className="mt-1 text-xs text-slate-500">
                    Supporting governance or lookup entity.
                  </p>
                ) : (
                  <ul className="mt-2 space-y-2">
                    {connectedRelationships.map((r, i) => (
                      <li key={i} className="text-xs leading-relaxed text-slate-700">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedEntityName(
                              r.parent === selectedEntity.name ? r.child : r.parent
                            )
                          }
                          className="font-mono font-medium text-slate-900 underline-offset-2 hover:underline"
                        >
                          {r.parent} → {r.child}
                        </button>
                        <span className="ml-1.5 font-mono text-slate-500">({r.cardinality})</span>
                        <p className="text-slate-500">{r.meaning}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Full Entity Catalogue Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">
            Entity Catalogue ({visibleEntities.length})
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
              <tr>
                <th className="px-4 py-2.5 font-medium">Entity</th>
                <th className="px-4 py-2.5 font-medium">Service Boundary</th>
                <th className="px-4 py-2.5 font-medium">Key Fields</th>
                <th className="px-4 py-2.5 font-medium">Purpose</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleEntities.map((entity) => (
                <tr
                  key={entity.name}
                  onClick={() => setSelectedEntityName(entity.name)}
                  className={`cursor-pointer transition-colors hover:bg-slate-50 ${
                    selectedEntityName === entity.name ? 'bg-slate-50' : ''
                  }`}
                >
                  <td className="whitespace-nowrap px-4 py-2.5 font-mono font-medium text-slate-900">
                    {entity.name}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{entity.domain}</td>
                  <td className="max-w-sm px-4 py-2.5 font-mono text-[11px] text-slate-600">
                    {entity.key_fields}
                  </td>
                  <td className="max-w-md px-4 py-2.5 text-slate-600">{entity.purpose}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
