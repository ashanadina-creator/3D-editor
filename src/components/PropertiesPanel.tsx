import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, Link2, Plus, Trash2, Unlink } from 'lucide-react';
import type { CustomPropertyDefinition, CustomPropertyWidget, SceneObject } from '../engine/types';
import { evaluateCustomPropertyDrivers } from '../engine/driverEngine';
import { useAnimationPropertyContext } from './AnimatableValue';
import { Tabs } from './Tabs';
type DriverTargetPath = NonNullable<CustomPropertyDefinition['driver']>['targetPath'];
const customAnimationId = (objectId: string, propertyId: string) => `custom:${objectId}:${propertyId}`;

interface Props { object: SceneObject | undefined; objects: SceneObject[]; sceneCustomProperties?: CustomPropertyDefinition[]; onUpdateObject: (id: string, patch: Partial<SceneObject>) => void; }
const input = 'w-full min-h-10 rounded-lg border border-white/10 bg-[#11151d] px-3 text-sm text-slate-100 outline-none focus:border-sky-400/60';
const action = 'min-h-10 px-3 rounded-lg border border-white/10 bg-[#252b36] text-xs font-semibold text-slate-200';
const makeId = () => 'cp_' + Date.now().toString(36).replace(/[^a-z0-9]/gi, '') + '_' + Math.random().toString(36).slice(2, 7);

export const PropertiesPanel: React.FC<Props> = ({ object, objects, sceneCustomProperties = [], onUpdateObject }) => {
  const [tab, setTab] = useState('General');
  const [name, setName] = useState('');
  const [tabName, setTabName] = useState('General');
  const [section, setSection] = useState('Custom');
  const [widget, setWidget] = useState<CustomPropertyWidget>('number');
  const [builder, setBuilder] = useState(false);
  const [driverId, setDriverId] = useState<string | null>(null);
  const [driverSourceId, setDriverSourceId] = useState('');
  const animation = useAnimationPropertyContext();
  const properties = object?.customProperties ?? [];
  const tabs = Array.from(new Set(['General', ...properties.map(p => p.tab || 'General')]));
  const visible = properties.filter(p => (p.tab || 'General') === tab);
  const sections = Array.from(new Set(visible.map(p => p.section || 'Custom')));
  const driverProperties = useMemo(() => [
    ...objects.flatMap(item => (item.customProperties ?? []).map(property => ({ ...property, ownerId: item.id, ownerName: item.name }))),
    ...sceneCustomProperties.map(property => ({ ...property, ownerId: 'scene', ownerName: 'Scene' })),
  ], [objects, sceneCustomProperties]);
  const animatedSources = useMemo(() => {
    const values: Record<string, number> = {};
    if (animation) for (const item of objects) for (const property of item.customProperties ?? []) {
      const sampled = animation.sampledValues[customAnimationId(item.id, property.id)];
      if (typeof sampled === 'number') values[property.id] = sampled;
    }
    return values;
  }, [objects, animation?.sampledValues]);
  const evaluation = useMemo(() => evaluateCustomPropertyDrivers(driverProperties, animatedSources), [driverProperties, animatedSources]);
  useEffect(() => {
    if (!object) return;
    // When custom-property tracks exist, the Animation Engine owns all driver previews
    // (including downstream dependencies), avoiding per-frame scene-history writes.
    if (animation?.animation.tracks.some(track => track.kind === 'property' && track.targetId.startsWith('custom:') && track.keyframes.length > 0)) return;
    for (const property of properties) {
      const driver = property.driver;
      if (!driver?.enabled || !driver.targetPath) continue;
      const target = objects.find(item => item.id === (driver.targetObjectId || object.id));
      const result = evaluation.values.get(property.id);
      if (!target || result === undefined) continue;
      const path = driver.targetPath;
      if (path === 'roughness' || path === 'metalness' || path === 'opacity') {
        const current = path === 'opacity' ? (target.opacity ?? 1) : target[path];
        const next = Math.max(0, Math.min(1, result));
        if (Math.abs(current - next) > 1e-6) onUpdateObject(target.id, { [path]: next });
      } else {
        const axis = path === 'locationX' ? 0 : path === 'locationY' ? 1 : 2;
        const origin: [number, number, number] = [...(target.origin ?? [0, 0, 0])];
        if (Math.abs(origin[axis] - result) > 1e-6) { origin[axis] = result; onUpdateObject(target.id, { origin }); }
      }
    }
  }, [object?.id, properties, evaluation, objects, onUpdateObject, animation]);
  const save = (next: CustomPropertyDefinition[]) => { if (object) onUpdateObject(object.id, { customProperties: next }); };
  if (!object) return <div className="p-5 text-center text-sm text-slate-400">Pilih objek untuk melihat properties.</div>;
  const update = (id: string, patch: Partial<CustomPropertyDefinition>) => save(properties.map(p => p.id === id ? { ...p, ...patch } : p));
  const create = () => {
    if (!name.trim()) return;
    const value: CustomPropertyDefinition['value'] = widget === 'number' || widget === 'slider' ? 0 : widget === 'color' ? '#8b75d9' : widget === 'checkbox' ? false : '';
    save([...properties, { id: makeId(), name: name.trim(), tab: tabName.trim() || 'General', section: section.trim() || 'Custom', widget, value, min: 0, max: 1, step: 0.01 }]);
    setTab(tabName.trim() || 'General'); setName(''); setBuilder(false);
  };
  return <div className="mx-auto w-full max-w-3xl space-y-3 pb-2">
    <header className="flex items-center justify-between gap-2"><div className="min-w-0"><div className="text-sm font-semibold">Object Properties</div><div className="truncate text-[11px] text-slate-400">{object.name}</div></div><span className="rounded-full border border-sky-400/20 bg-sky-400/10 px-2.5 py-1 text-[10px] text-sky-200">Inspector</span></header>
    <section className="space-y-3 rounded-xl border border-white/10 bg-[#202530] p-3">
      <div className="text-xs font-semibold">Transform</div>
      <div className="space-y-1"><div className="text-[10px] uppercase tracking-wider text-slate-500">Location</div><div className="grid grid-cols-3 gap-2">{(['X','Y','Z'] as const).map((axis,i) => <label key={axis} className="min-w-0 space-y-1"><span className="block text-[10px] text-slate-400">{axis}</span><input className={input + ' font-mono'} type="number" step="0.01" value={object.origin?.[i] ?? 0} onChange={e => { const next: [number,number,number] = [...(object.origin ?? [0,0,0])] as [number,number,number]; next[i] = Number(e.target.value); onUpdateObject(object.id,{origin:next}); }}/></label>)}</div></div>
      <p className="text-[10px] text-slate-500">Rotation and scale are not yet represented as editable object-level properties in the current scene model.</p>
    </section>
    <section className="space-y-2 rounded-xl border border-white/10 bg-[#202530] p-3">
      <div className="text-xs font-semibold">Object</div>
      <label className="block space-y-1"><span className="text-[10px] text-slate-400">Name</span><input className={input} value={object.name} onChange={e => onUpdateObject(object.id,{name:e.target.value})}/></label>
      <div className="grid grid-cols-2 gap-2"><label className="space-y-1"><span className="text-[10px] text-slate-400">Roughness</span><input className={input} type="number" min="0" max="1" step="0.01" value={object.roughness} onChange={e => onUpdateObject(object.id,{roughness:Math.max(0,Math.min(1,Number(e.target.value)))})}/></label><label className="space-y-1"><span className="text-[10px] text-slate-400">Metalness</span><input className={input} type="number" min="0" max="1" step="0.01" value={object.metalness} onChange={e => onUpdateObject(object.id,{metalness:Math.max(0,Math.min(1,Number(e.target.value)))})}/></label></div>
      <label className="flex min-h-10 items-center justify-between text-xs text-slate-300"><span>Visible in viewport</span><input className="h-5 w-5 accent-sky-500" type="checkbox" checked={object.visible} onChange={e => onUpdateObject(object.id,{visible:e.target.checked})}/></label>
    </section>
    <section className="space-y-3 rounded-xl border border-white/10 bg-[#202530] p-3">
      <div className="flex items-center justify-between gap-2"><div><div className="text-xs font-semibold">Custom Properties</div><div className="text-[10px] text-slate-500">Saved with this object</div></div><button type="button" className={action} onClick={() => setBuilder(v => !v)}><Plus className="mr-1 inline h-3.5 w-3.5"/>Add</button></div>
      <Tabs
        ariaLabel="Object Custom Property Tabs"
        value={tab}
        onChange={setTab}
        accent="sky"
        surfaceClassName="bg-[#171c25]"
        panelClassName="p-2.5 space-y-3"
        items={tabs.map((t) => ({ id: t, label: t }))}
      >
      {builder && <div className="space-y-2 rounded-lg border border-sky-400/20 bg-sky-400/5 p-3"><div className="text-xs font-semibold text-sky-200">Create property</div><input className={input} value={name} onChange={e => setName(e.target.value)} placeholder="Property name"/><div className="grid grid-cols-2 gap-2"><input className={input} value={tabName} onChange={e => setTabName(e.target.value)} placeholder="Tab"/><input className={input} value={section} onChange={e => setSection(e.target.value)} placeholder="Section"/></div><select className={input} value={widget} onChange={e => setWidget(e.target.value as CustomPropertyWidget)}><option value="number">Number</option><option value="slider">Slider</option><option value="color">Color picker</option><option value="text">Textbox</option><option value="checkbox">Checkbox</option></select><div className="flex gap-2"><button type="button" className={action + ' flex-1'} onClick={() => setBuilder(false)}>Cancel</button><button type="button" disabled={!name.trim()} className="min-h-10 flex-1 rounded-lg bg-sky-500 text-xs font-bold text-slate-950 disabled:opacity-40" onClick={create}>Create</button></div></div>}
      {sections.map(s => <div key={s} className="space-y-2"><div className="border-b border-white/5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{s}</div>{visible.filter(p => (p.section || 'Custom') === s).map(p => {
        const driven = Boolean(p.driver?.enabled); const result = evaluation.values.get(p.id); const error = evaluation.errors.get(p.id); const animatedValue = animation?.sampledValues[customAnimationId(object.id,p.id)]; const baseValue = animatedValue !== undefined ? animatedValue : p.value; const value = driven && result !== undefined ? result : baseValue;
        return <div key={p.id} className="space-y-2 rounded-lg border border-white/5 bg-[#171c25] p-2.5">
          <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs font-medium">{p.name}</span><button type="button" className={'flex h-9 w-9 items-center justify-center rounded-lg ' + (driven ? 'bg-violet-500/20 text-violet-200' : 'bg-white/5 text-slate-400')} onClick={() => setDriverId(driverId === p.id ? null : p.id)} aria-label="Driver settings"><Link2 className="h-4 w-4"/></button>{typeof p.value === 'number' && !driven && animation && <button type="button" className={'min-h-9 rounded-lg px-2 text-[10px] font-semibold ' + (animation.animation.tracks.some(track => track.kind === 'property' && track.targetId === customAnimationId(object.id,p.id) && track.keyframes.length > 0) ? 'bg-cyan-500/20 text-cyan-200' : 'bg-white/5 text-slate-300')} onClick={() => animation.toggleKeyframe(customAnimationId(object.id,p.id), `${object.name} · ${p.name}`, typeof value === 'number' ? value : p.value as number, 'number')} aria-label="Toggle property keyframe">◇ Key</button>}<button type="button" className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/10 text-red-300" onClick={() => save(properties.filter(item => item.id !== p.id))} aria-label="Delete property"><Trash2 className="h-4 w-4"/></button></div>
          {p.widget === 'slider' && typeof value === 'number' && <div className="flex items-center gap-2"><input className="min-w-0 flex-1 accent-sky-500" type="range" min={p.min ?? 0} max={p.max ?? 1} step={p.step ?? 0.01} value={Math.max(p.min ?? 0,Math.min(p.max ?? 1,value))} disabled={driven} onChange={e => update(p.id,{value:Number(e.target.value)})}/><span className="w-12 text-right font-mono text-xs">{value.toFixed(2)}</span></div>}
          {p.widget === 'number' && typeof value === 'number' && <input className={input} type="number" value={value} disabled={driven} onChange={e => update(p.id,{value:Number(e.target.value)})}/>}
          {p.widget === 'color' && typeof value === 'string' && <input className="h-11 w-full rounded-lg border border-white/10 bg-[#11151d] p-1" type="color" value={value} onChange={e => update(p.id,{value:e.target.value})}/>}
          {p.widget === 'text' && typeof value === 'string' && <input className={input} value={value} onChange={e => update(p.id,{value:e.target.value})}/>}
          {p.widget === 'checkbox' && typeof value === 'boolean' && <label className="flex min-h-10 items-center justify-between text-xs"><span>Enabled</span><input className="h-5 w-5 accent-sky-500" type="checkbox" checked={value} onChange={e => update(p.id,{value:e.target.checked})}/></label>}
          {driverId === p.id && <div className="space-y-2 rounded-lg border border-violet-400/20 bg-violet-500/5 p-2.5"><div className="flex items-center gap-2 text-xs font-semibold text-violet-200">{driven ? <Unlink className="h-3.5 w-3.5"/> : <Link2 className="h-3.5 w-3.5"/>}Driver expression</div><label className="flex min-h-9 items-center justify-between text-xs"><span>Enabled</span><input type="checkbox" className="h-5 w-5 accent-violet-500" checked={driven} onChange={e => update(p.id,{driver:{enabled:e.target.checked,expression:p.driver?.expression || p.id}})}/></label><input className={input} value={p.driver?.expression ?? p.id} onChange={e => update(p.id,{driver:{...p.driver,enabled:p.driver?.enabled ?? true,expression:e.target.value}})} placeholder="custom-property-id * 2"/><div className="grid grid-cols-2 gap-2"><select className={input} value={p.driver?.targetObjectId || object.id} onChange={e => update(p.id,{driver:{...p.driver,enabled:p.driver?.enabled ?? true,expression:p.driver?.expression ?? p.id,targetObjectId:e.target.value}})}><option value={object.id}>This object</option>{objects.filter(item => item.id !== object.id).map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select><select className={input} value={p.driver?.targetPath || ''} onChange={e => update(p.id,{driver:{...p.driver,enabled:p.driver?.enabled ?? true,expression:p.driver?.expression ?? p.id,targetObjectId:p.driver?.targetObjectId || object.id,targetPath:(e.target.value || undefined) as DriverTargetPath}})}><option value="">No target</option><option value="roughness">Roughness</option><option value="metalness">Metalness</option><option value="opacity">Opacity</option><option value="locationX">Location X</option><option value="locationY">Location Y</option><option value="locationZ">Location Z</option></select></div><p className="text-[10px] text-slate-400">Use these numeric property IDs as variables. Functions: sin, cos, sqrt, abs, min, max, clamp, round, floor, ceil, pow. Constants: pi, e.</p><div className="space-y-1.5 rounded-lg border border-white/5 bg-black/10 p-2"><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Driver source browser</div><div className="flex gap-1.5"><select className={input + ' min-w-0 flex-1'} value={driverSourceId} onChange={e => setDriverSourceId(e.target.value)}><option value="">Choose numeric property…</option>{driverProperties.filter(item => typeof item.value === 'number' && item.id !== p.id).map(item => <option key={`${item.ownerId}:${item.id}`} value={item.id}>{item.ownerName} · {item.name}</option>)}</select><button type="button" className={action} disabled={!driverSourceId} onClick={() => { const current = p.driver?.expression || ''; const expression = !current || current === p.id ? driverSourceId : `${current} + ${driverSourceId}`; update(p.id,{driver:{...p.driver,enabled:true,expression}}); }}>Insert</button></div><div className="flex flex-wrap gap-1">{[' + ',' - ',' * ',' / ',' ( ', ' ) '].map(op => <button key={op} type="button" className="min-h-8 min-w-8 rounded-md bg-white/5 px-2 text-xs text-slate-200" onClick={() => update(p.id,{driver:{...p.driver,enabled:true,expression:(p.driver?.expression || '') + op}})}>{op.trim()}</button>)}</div><div className="max-h-24 space-y-1 overflow-y-auto">{driverProperties.filter(item => typeof item.value === 'number').map(item => <div key={`${item.ownerId}:${item.id}`} className="flex items-center justify-between gap-2 text-[10px]"><span className="truncate text-slate-400">{item.ownerName} · {item.name}</span><code className="shrink-0 text-violet-200">{item.id}</code></div>)}</div></div>{error && <div className="flex items-start gap-1.5 text-[10px] text-red-300"><AlertCircle className="h-3.5 w-3.5 shrink-0"/>{error}</div>}{driven && result !== undefined && <div className="text-xs text-violet-200">Evaluated: {result.toFixed(4)}</div>}</div>}
        </div>;
      })}</div>)}
      {visible.length === 0 && <div className="rounded-lg border border-dashed border-white/10 p-4 text-center text-xs text-slate-500">No properties in this tab yet.</div>}
      </Tabs>
    </section>
    <p className="px-1 text-[10px] text-slate-500">Custom property definitions and values are stored on the object and included in scene history and Zeliya serialization.</p>
  </div>;
};
