import { useEffect, useRef } from 'react'
import type { ReactNode } from 'react'
import { X } from 'lucide-react'

export function Sheet({title,children,onClose,footer}:{title:string;children:ReactNode;onClose:()=>void;footer?:ReactNode}) {
  const ref=useRef<HTMLElement>(null)
  const close=useRef(onClose)
  useEffect(()=>{close.current=onClose},[onClose])
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null
    const overflow=document.body.style.overflow
    document.body.style.overflow='hidden'
    ref.current?.focus()
    const key=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){e.preventDefault();close.current()}
      if(e.key==='Tab'){
        const nodes=ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input, select, textarea, [tabindex="0"]')
        if(!nodes?.length)return
        const first=nodes[0],last=nodes[nodes.length-1]
        if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus()}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus()}
      }
    }
    document.addEventListener('keydown',key)
    return()=>{document.body.style.overflow=overflow;document.removeEventListener('keydown',key);previous?.focus()}
  },[])
  return <div className="sheet-scrim" onMouseDown={e=>{if(e.target===e.currentTarget)onClose()}}><section className="sheet" ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}><div className="sheet-handle"/><header className="sheet-header"><h2>{title}</h2><button className="icon-button" onClick={onClose} aria-label="Close dialog"><X size={21}/></button></header><div className="sheet-body">{children}</div>{footer&&<footer className="sheet-footer">{footer}</footer>}</section></div>
}
