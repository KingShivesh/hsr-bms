import { useEffect, useId, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Button, Input, SkeletonBlock } from "../../components/ui/index.js";
import { searchMembers, getRecentMembers } from "../../api/index.js";
import { formatCurrency } from "../../utils/format.js";
export default function CheckoutCustomer({ value, label, onChange, onDraftPending, required, disabled }) {
  const [query,setQuery]=useState(""),[expanded,setExpanded]=useState(false),[rows,setRows]=useState([]),[loading,setLoading]=useState(false),[error,setError]=useState(""),[retry,setRetry]=useState(0),[index,setIndex]=useState(0);
  const [selectedLabel,setSelectedLabel]=useState("");
  const input=useRef(null),id=useId();
  useEffect(()=>{onDraftPending?.(!!query.trim()&&!value?.member_id&&query!==value?.name);},[query,value?.member_id,value?.name,onDraftPending]);
  useEffect(()=>{if(required&&!value?.member_id&&!disabled){input.current?.focus();setExpanded(true);}},[required,value?.member_id,disabled]);
  useEffect(()=>{
    if(!expanded||value?.member_id)return;
    let active=true;setLoading(true);setError("");setRows([]);setIndex(0);
    const timer=setTimeout(async()=>{try{const {data}=await(query.trim().length>=3?searchMembers(query.trim()):getRecentMembers());if(!Array.isArray(data))throw Error("Member lookup unavailable");if(active)setRows(data.filter(row=>row?.id!=null));}catch(err){if(active)setError(err.userMessage||"Member lookup failed.");}finally{if(active)setLoading(false);}},query?150:0);
    return()=>{active=false;clearTimeout(timer);};
  },[query,expanded,value?.member_id,retry]);
  function select(row){setSelectedLabel(row.nm||"Member");onChange({member_id:row.id,recalculate_rate:true});setQuery("");setExpanded(false);}
  return <div className="fc-customer"><label htmlFor={id}>{required?"Member for Credit":"Customer (optional)"}</label>
    <div className="fc-search"><Search size={18} aria-hidden="true"/><Input id={id} ref={input} role="combobox" aria-expanded={expanded&&!value?.member_id} aria-controls={`${id}-results`} aria-autocomplete="list" aria-activedescendant={expanded&&rows[index]?`${id}-${index}`:undefined} placeholder="Guest name or member phone" autoComplete="off" maxLength={80} disabled={disabled} value={value?.member_id?selectedLabel||label||"Linked member":query||value?.name||""}
      onFocus={()=>setExpanded(true)} onChange={event=>{setQuery(event.target.value);setExpanded(true);if(value?.member_id||!event.target.value){setSelectedLabel("");onChange({name:null,recalculate_rate:false});}}}
      onKeyDown={event=>{if(event.key==="Escape"){event.stopPropagation();setExpanded(false);}if(event.key==="ArrowDown"){event.preventDefault();setExpanded(true);setIndex(i=>Math.min(i+1,rows.length-1));}if(event.key==="ArrowUp"){event.preventDefault();setIndex(i=>Math.max(0,i-1));}if(event.key==="Enter"&&expanded&&rows[index]){event.preventDefault();select(rows[index]);}}}/>
      {(value?.member_id||query||value?.name)&&<Button className="fc-icon" title="Clear customer" aria-label="Clear customer" disabled={disabled} onClick={()=>{setQuery("");setSelectedLabel("");onChange({name:null,recalculate_rate:false});input.current?.focus();}}><X size={18}/></Button>}
    </div>
    {expanded&&!value?.member_id&&<div id={`${id}-results`} role="listbox" aria-label="Members" className="fc-members">{loading?<SkeletonBlock rows={2} label="Finding members"/>:error?<><p role="alert">{error}</p><Button onClick={()=>setRetry(n=>n+1)}>Retry members</Button></>:rows.length?rows.map((row,i)=><Button role="option" id={`${id}-${i}`} aria-selected={index===i} key={row.id} disabled={disabled} onClick={()=>select(row)}><strong>{row.nm||"Member"}</strong><span>{row.phone||row.id} · {row.hourly_rate!=null?`${formatCurrency(row.hourly_rate)}/hr`:"Club rate"}</span></Button>):<p>{query.trim().length>=3?"No matching members":"No recent members"}</p>}<Button onClick={()=>setExpanded(false)}>Done</Button></div>}
    {expanded&&!!query.trim()&&!required&&!value?.member_id&&<Button onClick={()=>{onChange({name:query.trim(),recalculate_rate:false});setExpanded(false);setQuery("");}}>Use guest name · {query.trim()}</Button>}
    {required&&!value?.member_id&&<p className="fc-validation" role="status">Select a member for Credit.</p>}
  </div>;
}
