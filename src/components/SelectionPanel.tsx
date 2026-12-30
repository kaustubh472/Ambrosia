import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { ChevronDown, ChevronUp, X } from 'lucide-react'
import type { Plot } from '../types'
import { labels } from '../lib/localStore'

export function DetailPanel({id,title,eyebrow,summary,children,onClose,footer}:{id:string;title:string;eyebrow:string;summary:ReactNode;children:ReactNode;onClose:()=>void;footer?:ReactNode}) {
 const [expanded,setExpanded]=useState(false)
 useEffect(()=>setExpanded(false),[id])
 useEffect(()=>{const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!document.querySelector('[aria-modal="true"]'))onClose()};document.addEventListener('keydown',key);return()=>document.removeEventListener('keydown',key)},[onClose])
 return <aside className={`selection-panel ${expanded?'is-expanded':''}`} aria-label={`${title} details`}>
  <header><div><small>{eyebrow}</small><h2>{title}</h2><span>{summary}</span></div><button className="icon-button" aria-label="Close plot details" onClick={onClose}><X size={20}/></button></header>
  <button className="panel-expand" onClick={()=>setExpanded(v=>!v)} aria-expanded={expanded}>{expanded?'Collapse details':'View full details'}{expanded?<ChevronDown size={18}/>:<ChevronUp size={18}/>}</button>
  <div className="selection-body">{children}</div>{footer&&<footer>{footer}</footer>}
 </aside>
}

export function SelectionPanel({plot,children,onClose,footer}:{plot:Plot;children:ReactNode;onClose:()=>void;footer?:ReactNode}) {
 const summary=<span className={`badge ${plot.status}`} role="status">{labels[plot.status]}</span>
 return <DetailPanel id={plot.id} title={`Plot ${plot.number}`} eyebrow={`SECTOR ${plot.sector}`} summary={summary} onClose={onClose} footer={footer}>{children}</DetailPanel>
}
