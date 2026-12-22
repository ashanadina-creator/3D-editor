import React, { useState } from 'react';
import { Plus, Trash2, Zap } from 'lucide-react';
import type { CustomPropertyDefinition, CustomPropertyWidget, SceneObject } from '../engine/types';

interface Props {
  properties: CustomPropertyDefinition[];
  objects: SceneObject[];
  onChange: (properties: CustomPropertyDefinition[]) => void;
}
const field = 'w-full min-h-10 rounded-lg border border-white/10 bg-[#11151d] px-3 text-sm text-slate-100 outline-none focus:border-sky-400/60';
const button = 'min-h-10 px-3 rounded-lg border border-white/10 bg-[#252b36] text-xs font-semibold text-slate-200';
const makeId = () => 'scene_cp_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);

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
    setName('');
    setBuilder(false);
  };
  const update = (id: string, patch: Partial<CustomPropertyDefinition>) => onChange(properties.map(item => item.id === id ? { ...item, ...patch } : item));
  const updateDriver = (item: CustomPropertyDefinition, patch: Partial<NonNullable<CustomPropertyDefinition['driver']>>) => {
    update(item.id, { driver: { enabled: false, expression: '0', targetPath: 'shapeKeyValue', ...item.driver, ...patch } });
  };
  return <div className="mx-auto w-full max-w-3xl space-y-3 pb-2">
    <header className="flex items-center justify-between gap-2"><div><div className="text-sm font-semibold">Scene Custom Properties</div><div className="text-[11px] text-slate-400">Universal · tidak terikat pada object tertentu</div></div><button type="button" className={button} onClick={() => setBuilder(v => !v)}><Plus className="mr-1 inline h-3.5 w-3.5"/> Add</button></header>
    <div className="flex gap-1.5 overflow-x-auto no-scrollbar">{tabs.map(item => <button key={item} type="button" onClick={() => setTab(item)} className={'min-h-9 shrink-0 rounded-lg px-3 text-xs font-semibold ' + (tab === item ? 'bg-sky-500 text-slate-950' : 'bg-[#11151d] text-slate-300')}>{item}</button>)}</div>
    {builder && <section className="space-y-2 rounded-xl border border-sky-400/20 bg-[#202530] p-3"><div className="text-xs font-semibold text-sky-200">Create scene property</div><input className={field} value={name} onChange={e => setName(e.target.value)} placeholder="Property name"/><input className={field} value={section} onChange={e => setSection(e.target.value)} placeholder="Section"/><select className={field} value={widget} onChange={e => setWidget(e.target.value as CustomPropertyWidget)}><option value="number">Number</option><option value="slider">Slider</option><option value="color">Color picker</option><option value="text">Textbox</option><option value="checkbox">Checkbox</option></select><div className="flex gap-2"><button type="button" className={button + ' flex-1'} onClick={() => setBuilder(false)}>Cancel</button><button type="button" disabled={!name.trim()} className="min-h-10 flex-1 rounded-lg bg-sky-500 text-xs font-bold text-slate-950 disabled:opacity-40" onClick={create}>Create</button></div></section>}
    {visible.length === 0 && <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-xs text-slate-500">Belum ada Custom Property pada Scene. Tambahkan property untuk dipakai lintas object.</div>}
    {Array.from(new Set(visible.map(item => item.section || 'Custom'))).map(group => <section key={group} className="space-y-2 rounded-xl border border-white/10 bg-[#202530] p-3"><div className="border-b border-white/5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">{group}</div>{visible.filter(item => (item.section || 'Custom') === group).map(item => {
      const numeric = typeof item.value === 'number' && (item.widget === 'number' || item.widget === 'slider');
      const targetObjects = objects.filter(object => (object.mesh.shapeKeys?.length ?? 0) > 0);
      const selectedTarget = targetObjects.find(object => object.id === item.driver?.targetObjectId);
      const driver = item.driver;
      return <div key={item.id} className="space-y-2 rounded-lg border border-white/5 bg-[#171c25] p-2.5">
        <div className="flex items-center gap-2"><span className="min-w-0 flex-1 truncate text-xs font-medium">{item.name}</span><button type="button" className="flex h-9 w-9 items-center justify-center rounded-lg bg-red-500/10 text-red-300" onClick={() => onChange(properties.filter(value => value.id !== item.id))} aria-label={'Delete ' + item.name}><Trash2 className="h-4 w-4"/></button></div>
        {item.widget === 'number' && typeof item.value === 'number' && <input className={field} type="number" value={item.value} onChange={e => update(item.id,{value:Number(e.target.value)})}/>}
        {item.widget === 'slider' && typeof item.value === 'number' && <div className="flex items-center gap-2"><input className="min-w-0 flex-1 accent-sky-500" type="range" min={item.min ?? 0} max={item.max ?? 1} step={item.step ?? 0.01} value={item.value} onChange={e => update(item.id,{value:Number(e.target.value)})}/><span className="w-12 text-right font-mono text-xs">{item.value.toFixed(2)}</span></div>}
        {item.widget === 'color' && typeof item.value === 'string' && <input className="h-11 w-full rounded-lg border border-white/10 bg-[#11151d] p-1" type="color" value={item.value} onChange={e => update(item.id,{value:e.target.value})}/>}
        {item.widget === 'text' && typeof item.value === 'string' && <input className={field} value={item.value} onChange={e => update(item.id,{value:e.target.value})}/>}
        {item.widget === 'checkbox' && typeof item.value === 'boolean' && <label className="flex min-h-10 items-center justify-between text-xs"><span>Enabled</span><input className="h-5 w-5 accent-sky-500" type="checkbox" checked={item.value} onChange={e => update(item.id,{value:e.target.checked})}/></label>}
        {numeric && <details className="rounded-lg border border-violet-400/20 bg-violet-500/5 p-2" open={!!driver?.enabled}>
          <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 text-[11px] font-semibold text-violet-200"><Zap className="h-3.5 w-3.5"/> Driver · Shape Key</summary>
          <div className="mt-2 space-y-2">
            <label className="flex min-h-9 items-center gap-2 text-xs text-slate-300"><input type="checkbox" className="h-4 w-4 accent-violet-400" checked={!!driver?.enabled} onChange={e => updateDriver(item,{enabled:e.target.checked,targetPath:'shapeKeyValue'})}/> Aktifkan Driver</label>
            <label className="block space-y-1 text-[10px] text-slate-400">Target Object
              <select className={field} value={driver?.targetObjectId ?? ''} onChange={e => updateDriver(item,{targetObjectId:e.target.value,targetShapeKeyId:targetObjects.find(o=>o.id===e.target.value)?.mesh.shapeKeys?.[0]?.id,targetPath:'shapeKeyValue'})}>
                <option value="">Pilih object</option>{targetObjects.map(object => <option key={object.id} value={object.id}>{object.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-[10px] text-slate-400">Target Shape Key
              <select className={field} value={driver?.targetShapeKeyId ?? ''} onChange={e => updateDriver(item,{targetShapeKeyId:e.target.value,targetPath:'shapeKeyValue'})} disabled={!selectedTarget}>
                <option value="">Pilih Shape Key</option>{(selectedTarget?.mesh.shapeKeys ?? []).map(key => <option key={key.id} value={key.id}>{key.name}</option>)}
              </select>
            </label>
            <label className="block space-y-1 text-[10px] text-slate-400">Expression
              <input className={field} value={driver?.expression ?? '0'} onChange={e => updateDriver(item,{expression:e.target.value,targetPath:'shapeKeyValue'})} placeholder="Contoh: Control * 0.01"/>
            </label>
            <div className="rounded-md bg-black/20 p-2 text-[10px] leading-relaxed text-slate-400">
              Gunakan nama unik atau ID Custom Property numerik lain sebagai variabel. Contoh: <span className="text-violet-200">Control * 0.01</span>. Fungsi: sin, cos, abs, min, max, clamp, sqrt, round.
              {properties.some(source => source.id !== item.id && typeof source.value === 'number') && <div className="mt-1">Sumber: {properties.filter(source => source.id !== item.id && typeof source.value === 'number').map(source => <span key={source.id} className="mr-1 text-slate-300">{source.name}</span>)}</div>}
            </div>
          </div>
        </details>}
      </div>;
    })}</section>)}
    <p className="px-1 text-[10px] text-slate-500">Scene Custom Properties disimpan bersama project, bukan pada object yang sedang dipilih.</p>
  </div>;
};
