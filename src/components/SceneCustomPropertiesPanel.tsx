import React, { useState } from 'react';
import { Plus, Trash2, Zap } from 'lucide-react';
import type { CustomPropertyDefinition, CustomPropertyWidget, SceneObject, CustomPropertyDriverVariable, DriverTransformChannel } from '../engine/types';
import { buildDriverDependencyGraph, evaluateCustomPropertyDrivers, findDriverDependencyCycles } from '../engine/driverEngine';

interface Props { properties: CustomPropertyDefinition[]; objects: SceneObject[]; onChange: (properties: CustomPropertyDefinition[]) => void; }
const field = 'w-full min-h-10 rounded-lg border border-white/10 bg-[#11151d] px-3 text-sm text-slate-100 outline-none focus:border-sky-400/60';
const button = 'min-h-10 px-3 rounded-lg border border-white/10 bg-[#252b36] text-xs font-semibold text-slate-200';
const makeId = () => 'scene_cp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
const channels: DriverTransformChannel[] = ['locationX','locationY','locationZ','roughness','metalness','opacity'];

export const SceneCustomPropertiesPanel: React.FC<Props> = ({ properties, objects, onChange }) => {
  const [name, setName] = useState('');
  const [tab, setTab] = useState('General');
  const [section, setSection] = useState('Custom');
  const [widget, setWidget] = useState<CustomPropertyWidget>('number');
  const [builder, setBuilder] = useState(false);
  const tabs = Array.from(new Set(['General', ...properties.map(item => item.tab || 'General')]));
  const visible = properties.filter(item => (item.tab || 'General') === tab);
  const create = () => {
    if (!name.trim()) return;
    const value: CustomPropertyDefinition['value'] = widget === 'number' || widget === 'slider' ? 0 : widget === 'color' ? '#8b75d9' : widget === 'checkbox' ? false : '';
    onChange([...properties, { id: makeId(), name: name.trim(), tab, section: section.trim() || 'Custom', widget, value, min: 0, max: 1, step: 0.01 }]);
    setName(''); setBuilder(false);
  };
  const update = (id: string, patch: Partial<CustomPropertyDefinition>) => onChange(properties.map(item => item.id === id ? { ...item, ...patch } : item));
  const updateDriver = (item: CustomPropertyDefinition, patch: Partial<NonNullable<CustomPropertyDefinition['driver']>>) =>
    update(item.id, { driver: { enabled: false, expression: '0', targetPath: 'shapeKeyValue', ...item.driver, ...patch } });
  const addVariable = (item: CustomPropertyDefinition) => {
    const variables = item.driver?.variables ?? [];
    const variable: CustomPropertyDriverVariable = { id: makeId(), name: 'var' + (variables.length + 1), sourceType: 'sceneProperty', sourceId: properties.find(p => p.id !== item.id && typeof p.value === 'number')?.id ?? '' };
    updateDriver(item, { variables: [...variables, variable] });
  };
  const patchVariable = (item: CustomPropertyDefinition, id: string, patch: Partial<CustomPropertyDriverVariable>) =>
    updateDriver(item, { variables: (item.driver?.variables ?? []).map(v => v.id === id ? { ...v, ...patch } : v) });
  const targetObjects = objects;
  const dependencyGraph = buildDriverDependencyGraph(properties);
  const cyclicDriverIds = findDriverDependencyCycles(dependencyGraph);
  const evaluation = evaluateCustomPropertyDrivers(properties, {}, objects);
  return <div className="mx-auto w-full max-w-3xl space-y-3 pb-2">
    <header className="flex items-center justify-between gap-2"><div><div className="text-sm font-semibold">Scene Custom Properties</div><div className="text-[11px] text-slate-400">Universal · tidak terikat pada object tertentu</div></div><button type="button" className={button} onClick={() => setBuilder(v => !v)}><Plus className="mr-1 inline h-3.5 w-3.5"/> Add</button></header>
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar">{tabs.map(item => <button key={item} type="button" onClick={() => setTab(item)} className={'min-h-9 shrink-0 rounded-lg px-3 text-xs font-semibold ' + (tab === item ? 'bg-sky-500 text-slate-950' : 'bg-[#11151d] text-slate-300')}>{item}</button>)}</div>
    {builder && <section className="space-y-2 rounded-xl border border-sky-400/20 bg-[#202530] p-3"><div className="text-xs font-semibold text-sky-200">Create scene property</div><input className={field} value={name} onChange={e => setName(e.target.value)} placeholder="Property name"/><input className={field} value={section} onChange={e => setSection(e.target.value)} placeholder="Section"/><select className={field} value={widget} onChange={e => setWidget(e.target.value as CustomPropertyWidget)}><option value="number">Number</option><option value="slider">Slider</option><option value="color">Color picker</option><option value="text">Textbox</option><option value="checkbox">Checkbox</option></select><div className="flex gap-2"><button type="button" className={button + ' flex-1'} onClick={() => setBuilder(false)}>Cancel</button><button type="button" disabled={!name.trim()} className="min-h-10 flex-1 rounded-lg bg-sky-500 text-xs font-bold text-slate-950 disabled:opacity-40" onClick={create}>Create</button></div></section>}
    {visible.length === 0 && <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-slate-500">Belum ada Custom Property pada Scene. Tambahkan property untuk dipakai lintas object.</div>}
    {Array.from(new Set(visible.map(item => item.section || 'Custom'))).map(group => <section key={group} className="space-y-2 rounded-xl border border-white/10 bg-[#202530] p-3"><div className="border-b border-white/5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{group}</div>{visible.filter(item => (item.section || 'Custom') === group).map(item => {
      const numeric = typeof item.value === 'number' && (item.widget === 'number' || item.widget === 'slider');
      const driver = item.driver;
      const selectedTarget = objects.find(object => object.id === driver?.targetObjectId);
      const error = driver?.enabled ? evaluation.errors.get(item.id) : undefined;
      const evaluatedValue = driver?.enabled ? evaluation.values.get(item.id) : undefined;
      const targetPath = driver?.targetPath ?? 'shapeKeyValue';
      const targetReady = targetPath === 'shapeKeyValue'
        ? Boolean(selectedTarget?.mesh.shapeKeys?.some(key => key.id === driver?.targetShapeKeyId))
        : Boolean(selectedTarget) && (targetPath !== 'smoothFactor' || Boolean(selectedTarget?.smoothMod))
          && (targetPath !== 'shrinkwrapOffset' || Boolean(selectedTarget?.shrinkwrap))
          && (targetPath !== 'subdivideLevels' || Boolean(selectedTarget?.subdivide));
      const targetStatus = !driver?.targetObjectId ? 'Pilih target object.'
        : !selectedTarget ? 'Target object tidak ditemukan.'
          : !targetReady ? targetPath === 'shapeKeyValue' ? 'Pilih Shape Key yang valid.' : 'Modifier yang dibutuhkan belum terpasang pada object.'
            : 'Target siap menerima nilai.';
      const dependencies = dependencyGraph.find(node => node.propertyId === item.id)?.dependencies ?? [];
      const hasCycle = cyclicDriverIds.has(item.id);
      return <div key={item.id} className="space-y-2 rounded-lg border border-white/5 bg-[#171c25] p-2.5">
        <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs font-medium">{item.name}</span><button type="button" className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/10 text-red-300" onClick={() => onChange(properties.filter(value => value.id !== item.id))} aria-label={'Delete ' + item.name}><Trash2 className="h-4 w-4"/></button></div>
        {item.widget === 'number' && typeof item.value === 'number' && <input className={field} type="number" value={item.value} onChange={e => update(item.id,{value:Number(e.target.value)})}/>}
        {item.widget === 'slider' && typeof item.value === 'number' && <div className="flex items-center gap-2"><input className="min-w-0 flex-1 accent-sky-500" type="range" min={item.min ?? 0} max={item.max ?? 1} step={item.step ?? 0.01} value={item.value} onChange={e => update(item.id,{value:Number(e.target.value)})}/><span className="w-12 text-right font-mono text-xs">{item.value.toFixed(2)}</span></div>}
        {item.widget === 'color' && typeof item.value === 'string' && <input className="h-11 w-full rounded-lg border border-white/10 bg-[#11151d] p-1" type="color" value={item.value} onChange={e => update(item.id,{value:e.target.value})}/>}
        {item.widget === 'text' && typeof item.value === 'string' && <input className={field} value={item.value} onChange={e => update(item.id,{value:e.target.value})}/>}
        {item.widget === 'checkbox' && typeof item.value === 'boolean' && <label className="flex min-h-10 items-center justify-between text-xs"><span>Enabled</span><input className="h-5 w-5 accent-sky-500" type="checkbox" checked={item.value} onChange={e => update(item.id,{value:e.target.checked})}/></label>}
        {numeric && <details className="rounded-lg border border-violet-400/20 bg-violet-500/5 p-2" open={!!driver?.enabled}>
          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 text-[11px] font-semibold text-violet-200"><Zap className="h-3.5 w-3.5"/> Driver · Advanced</summary>
          <div className="mt-2 space-y-2">
            <label className="flex min-h-9 items-center gap-2 text-xs text-slate-300"><input type="checkbox" className="h-4 w-4 accent-violet-400" checked={!!driver?.enabled} onChange={e => updateDriver(item,{enabled:e.target.checked})}/> Aktifkan Driver</label>
            <label className="block space-y-1 text-[10px] text-slate-400">Target
              <select className={field} value={driver?.targetPath ?? 'shapeKeyValue'} onChange={e => updateDriver(item,{targetPath:e.target.value as any})}>
                <option value="shapeKeyValue">Shape Key Value</option><option value="roughness">Object Roughness</option><option value="metalness">Object Metalness</option><option value="opacity">Object Opacity</option><option value="locationX">Object Location X</option><option value="locationY">Object Location Y</option><option value="locationZ">Object Location Z</option><option value="visible">Object Visibility (0/1)</option><option value="smoothFactor">Smooth Modifier Factor</option><option value="shrinkwrapOffset">Shrinkwrap Modifier Offset</option><option value="subdivideLevels">Subdivision Levels</option>
              </select>
            </label>
            <label className="block space-y-1 text-[10px] text-slate-400">Target Object
              <select className={field} value={driver?.targetObjectId ?? ''} onChange={e => updateDriver(item,{targetObjectId:e.target.value,targetShapeKeyId:objects.find(o=>o.id===e.target.value)?.mesh.shapeKeys?.[0]?.id})}>
                <option value="">Pilih object</option>{objects.map(object => <option key={object.id} value={object.id}>{object.name}</option>)}
              </select>
            </label>
            {(!driver?.targetPath || driver.targetPath === 'shapeKeyValue') && <label className="block space-y-1 text-[10px] text-slate-400">Shape Key
              <select className={field} value={driver?.targetShapeKeyId ?? ''} onChange={e => updateDriver(item,{targetShapeKeyId:e.target.value})} disabled={!selectedTarget}>
                <option value="">Pilih Shape Key</option>{(selectedTarget?.mesh.shapeKeys ?? []).map(key => <option key={key.id} value={key.id}>{key.name}</option>)}
              </select>
            </label>}
            <div className="space-y-2 rounded-lg bg-black/20 p-2">
              <div className="flex items-center justify-between"><span className="text-[10px] font-semibold text-slate-300">Variables</span><button type="button" className={button} onClick={() => addVariable(item)}><Plus className="mr-1 inline h-3 w-3"/> Add variable</button></div>
              {(driver?.variables ?? []).map(variable => <div key={variable.id} className="space-y-1 rounded-md border border-white/5 p-2">
                <div className="flex gap-1"><input className={field} aria-label="Variable name" value={variable.name} onChange={e => patchVariable(item,variable.id,{name:e.target.value})} placeholder="Variable name"/><button type="button" className="min-h-10 min-w-10 rounded-lg bg-red-500/10 text-red-300" onClick={() => updateDriver(item,{variables:(driver?.variables ?? []).filter(v=>v.id!==variable.id)})}><Trash2 className="mx-auto h-4 w-4"/></button></div>
                <select className={field} value={variable.sourceType} onChange={e => patchVariable(item,variable.id,{sourceType:e.target.value as any,sourceId:e.target.value==='sceneProperty'?(properties.find(p=>p.id!==item.id&&typeof p.value==='number')?.id ?? ''):(objects[0]?.id ?? '')})}><option value="sceneProperty">Scene Custom Property</option><option value="objectChannel">Object Channel</option></select>
                {variable.sourceType === 'sceneProperty' ? <select className={field} value={variable.sourceId} onChange={e => patchVariable(item,variable.id,{sourceId:e.target.value})}><option value="">Pilih numeric property</option>{properties.filter(p=>p.id!==item.id&&typeof p.value==='number').map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select> : <><select className={field} value={variable.sourceId} onChange={e => patchVariable(item,variable.id,{sourceId:e.target.value})}><option value="">Pilih object</option>{objects.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select><select className={field} value={variable.channel ?? 'locationX'} onChange={e => patchVariable(item,variable.id,{channel:e.target.value as DriverTransformChannel})}>{channels.map(channel=><option key={channel} value={channel}>{channel}</option>)}</select></>}
              </div>)}
              <label className="block space-y-1 text-[10px] text-slate-400">Expression<input className={field} value={driver?.expression ?? '0'} onChange={e => updateDriver(item,{expression:e.target.value})} placeholder="Contoh: strength * 0.01"/></label>
              <div className="text-[10px] leading-relaxed text-slate-400">Target tambahan: Visibility (0/1), Smooth Factor, Shrinkwrap Offset, dan Subdivision Levels (1–6). Target modifier hanya bekerja jika modifier terkait sudah terpasang pada object. Gunakan nama variable yang dibuat di atas. Contoh: <span className="text-violet-200">strength * 0.01 + height</span>. Fungsi: sin, cos, abs, min, max, clamp, sqrt, round. Nama property/ID lama Stage 5B tetap didukung.</div>
              <div className="rounded-md border border-white/5 bg-[#11151d] p-2 text-[10px] text-slate-400"><div className="mb-1 font-semibold uppercase tracking-wide text-slate-500">Dependency graph</div>{dependencies.length ? <div className="flex flex-wrap items-center gap-1">{dependencies.map(dependency => <span key={dependency.propertyId} className="rounded-md border border-sky-400/20 bg-sky-400/10 px-2 py-1 text-sky-200">{dependency.propertyName}</span>)}</div> : <span>Driver tidak membaca Scene Custom Property lain.</span>}{hasCycle && <div className="mt-1 text-red-300">Circular dependency terdeteksi pada graph.</div>}</div>
              <div className="rounded-md border border-violet-400/15 bg-violet-500/5 p-2 text-[10px]"><div className="mb-1 font-semibold uppercase tracking-wide text-violet-200">Evaluation monitor</div><div className="flex items-center justify-between gap-2"><span className="text-slate-400">Hasil evaluasi</span><span className="font-mono font-semibold text-slate-100">{error ? '—' : Number.isFinite(evaluatedValue) ? evaluatedValue!.toPrecision(6) : 'Tidak tersedia'}</span></div><div className="mt-1 flex items-start justify-between gap-2"><span className="shrink-0 text-slate-400">Target</span><span className={targetReady ? 'text-right text-emerald-300' : 'text-right text-amber-300'}>{targetStatus}</span></div>{!error && !targetReady && <div className="mt-1 text-slate-500">Nilai Driver tetap dihitung, tetapi belum diterapkan ke object.</div>}</div>
              {error && <div className="rounded-md border border-red-400/20 bg-red-500/10 p-2 text-[10px] text-red-300">Driver error: {error}</div>}
            </div>
          </div>
        </details>}
      </div>;
    })}</section>)}
    <p className="px-1 text-[10px] text-slate-500">Scene Custom Properties disimpan bersama project, bukan pada object yang sedang dipilih.</p>
  </div>;
};
