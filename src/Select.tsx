import {useId,useRef,useState} from 'react';
import {Check,ChevronDown} from 'lucide-react';
export function Select({id,label,value,options,onChange}:{id:string;label:string;value:string;options:{value:string;label:string;description?:string}[];onChange:(value:string)=>void}){
  const uid=useId(),dialog=useRef<HTMLDialogElement>(null),trigger=useRef<HTMLButtonElement>(null);const [open,setOpen]=useState(false),[active,setActive]=useState(0),[position,setPosition]=useState({left:0,top:0,width:260});
  function close(){dialog.current?.close();setOpen(false);trigger.current?.focus();}
  function show() {
    const box = trigger.current!.getBoundingClientRect();
    const width = Math.min(Math.max(box.width, 260), innerWidth - 32);
    const height = Math.min(options.length * 56 + 16, 320, innerHeight - 32);
    setPosition({
      left: Math.max(16, Math.min(box.left, innerWidth - width - 16)),
      top: box.bottom + height + 8 < innerHeight ? box.bottom + 8 : Math.max(16, box.top - height - 8),
      width,
    });
    const selected = Math.max(0, options.findIndex(o => o.value === value));
    setOpen(true);
    dialog.current!.showModal();
    // Focus immediately so a queued frame cannot undo the next key press.
    setActive(selected);
    dialog.current!.querySelectorAll<HTMLButtonElement>('[role=option]')[selected]?.focus();
  }
  function choose(next:string){onChange(next);close();}
  return <><button id={id} ref={trigger} className="select-trigger" type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-controls={uid} aria-expanded={open} onClick={show} onKeyDown={e=>{if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){e.preventDefault();show();}}}><span>{options.find(o=>o.value===value)?.label||value}</span><ChevronDown size={18}/></button>
    <dialog ref={dialog} className="select-popup" style={position} aria-label={`${label} options`} onCancel={e=>{e.preventDefault();close();}} onClick={e=>{if(e.target===e.currentTarget)close();}} onKeyDown={e=>{let index=active;if(e.key==='ArrowDown')index=(index+1)%options.length;else if(e.key==='ArrowUp')index=(index-1+options.length)%options.length;else if(e.key==='Home')index=0;else if(e.key==='End')index=options.length-1;else return;e.preventDefault();setActive(index);dialog.current?.querySelectorAll<HTMLButtonElement>('[role=option]')[index]?.focus();}}><div id={uid} role="listbox" aria-label={label}>{options.map((option,index)=><button type="button" key={option.value} role="option" aria-selected={value===option.value} tabIndex={active===index?0:-1} onFocus={()=>setActive(index)} onClick={()=>choose(option.value)}><span><strong>{option.label}</strong>{option.description&&<small>{option.description}</small>}</span>{value===option.value&&<Check size={18}/>}</button>)}</div></dialog></>;
}
