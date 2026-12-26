import { createElement, useCallback, useEffect, useRef, useState } from "react";
import { Banknote, QrCode, CreditCard, Split, Check, Snowflake } from "lucide-react";
import { Alert, Button, Drawer, Input, SkeletonBlock } from "../../components/ui/index.js";
import { quoteSession, previewCheckout, fastCheckout } from "../../api/index.js";
import { useToast } from "../../components/toastContext.js";
import { useConfirm } from "../../components/confirmContext.js";
import { AdjustSessionTime } from "./CheckoutControls.jsx";
import CheckoutCustomer from "./CheckoutCustomer.jsx";
import ReceiptPreview, { BillLines, PlayerAllocation } from "./ReceiptPreview.jsx";
import { paymentPlan } from "./paymentModel.js";
import { formatCurrency as money, formatDateTime } from "../../utils/format.js";
import "./fast-checkout.css";
import { useCounterFeedback } from "../counter/feedbackContext.js";

const methods = [["Cash",Banknote],["UPI",QrCode],["Credit",CreditCard],["Split",Split]];
export default function CheckoutPanel({table,open,onClose,onComplete,onPendingChange,onReviewHeld,readOnly=false}) {
  const tableId=table?.id || "";
  const {showToast}=useToast(),{requestConfirm}=useConfirm();
  const {play}=useCounterFeedback();
  const [quote,setQuote]=useState(null),[receipt,setReceipt]=useState(null),[loading,setLoading]=useState(false),[finalizing,setFinalizing]=useState(false);
  const [quoteError,setQuoteError]=useState(""),[error,setError]=useState(""),[method,setMethod]=useState("Cash");
  const [customer,setCustomer]=useState(null),[timeOverride,setTimeOverride]=useState(null),[timeDirty,setTimeDirty]=useState(false);
  const [customerDraft,setCustomerDraft]=useState(false);
  const [discount,setDiscount]=useState("none"),[discountValue,setDiscountValue]=useState(""),[reason,setReason]=useState("");
  const [cash,setCash]=useState(""),[splitCash,setSplitCash]=useState(""),[reference,setReference]=useState(""),[uncertain,setUncertain]=useState(false);
  const quoteRef=useRef(null),proposal=useRef({customer:null,time_override:null}),options=useRef({method:"Cash",discount:"none",value:""});
  const version=useRef(0),lock=useRef(false),frozen=useRef(null),initialCustomer=useRef(null),discardLock=useRef(false),reasonInput=useRef(null),rupeeTimer=useRef(null);
  const total=Number(quote?.tot || 0),plan=paymentPlan(total,method,cash,splitCash),locked=finalizing || uncertain;

  const reprice=useCallback(async (fresh=false)=>{
    const epoch=++version.current;setLoading(true);setQuoteError("");setError("");
    try {
      let base=quoteRef.current;
      if(!base || fresh){
        base=(await quoteSession(tableId,"Cash")).data;
        if(epoch!==version.current)return;
        if(!initialCustomer.current){
          proposal.current.customer=base.member_id?{member_id:base.member_id,recalculate_rate:false}:{name:base.nm || null,recalculate_rate:false};
          initialCustomer.current=proposal.current.customer;setCustomer(proposal.current.customer);
        }
      }
      const opt=options.current,pay=opt.method==="Credit"&&!proposal.current.customer?.member_id?"Cash":opt.method;
      const body={...proposal.current,session_key:base.session_key,closed_at_ms:base.session_ended_at,checkout_token_value:base.checkout_token,
        payment_method:pay,discount_type:opt.discount,discount_value:opt.discount==="rupee"?Number(opt.value)||0:0};
      const next=(await previewCheckout(tableId,body)).data;
      if(epoch!==version.current)return;
      quoteRef.current=next;setQuote(next);
    }catch(err){if(epoch===version.current)setQuoteError(err.userMessage || err.response?.data?.detail || "Could not prepare checkout.");}
    finally{if(epoch===version.current)setLoading(false);}
  },[tableId]);
  useEffect(()=>{
    if(!open||!tableId)return;
    quoteRef.current=null;proposal.current={customer:null,time_override:null};options.current={method:"Cash",discount:"none",value:""};
    initialCustomer.current=null;frozen.current=null;lock.current=false;
    setQuote(null);setReceipt(null);setCustomer(null);setCustomerDraft(false);setTimeOverride(null);setTimeDirty(false);setMethod("Cash");setDiscount("none");setDiscountValue("");setReason("");setCash("");setSplitCash("");setReference("");setUncertain(false);setError("");reprice();
    const epochRef=version;
    const timerRef=rupeeTimer;
    return()=>{epochRef.current++;clearTimeout(timerRef.current);};
  },[open,tableId,reprice]);
  function chooseMethod(next){if(locked)return;options.current.method=next;setMethod(next);setError("");setCash("");reprice();}
  function changeCustomer(next){const old=proposal.current.customer;proposal.current.customer=next;setCustomer(next);setError("");if(old?.member_id || next?.member_id)reprice();}
  function changeDiscount(next){clearTimeout(rupeeTimer.current);options.current.discount=next;setDiscount(next);setError("");if(next==="none")setReason("");else setTimeout(()=>reasonInput.current?.focus(),0);reprice();}
  const invalid=quoteError || plan.error || customerDraft || (method==="Credit"&&!customer?.member_id) || (Number(quote?.discount_amount)>0&&!reason.trim()) || timeDirty || (quote?.pin_required&&!timeOverride?.manager_pin);
  const blocked=quote?.checkout_blocked || quote?.held_order_count>0 || quote?.fast_checkout_version!==1;

  async function finalize(){
    if(readOnly && !frozen.current)return;
    if(lock.current || (!frozen.current && (!quote || invalid || blocked || loading)))return;
    lock.current=true;setFinalizing(true);onPendingChange?.(tableId,true);setError("");
    const submission=frozen.current || {reason:reason.trim(),body:{...proposal.current,session_key:quote.session_key,closed_at_ms:quote.session_ended_at,
      checkout_token_value:quote.checkout_token,payment_method:method,expected_total:total,discount_type:discount,
      discount_value:discount==="rupee"?Number(discountValue)||0:0,payment_reference:reference,
      ...(plan.cash||method==="Cash"?{cash_tendered:plan.tendered}:{}),...(plan.parts?{payment_split:plan.parts}:{}),upi_received:["UPI","Split"].includes(method)}};
    let saved=false;
    try{
      const {data}=await fastCheckout(tableId,submission.body,submission.reason);
      setReceipt(data);frozen.current=null;setUncertain(false);saved=true;
      play("payment", `receipt:${data.session_key || data.id}`);
      showToast(data.payment_status==="credit"?"Charged to member Credit":"Payment recorded","success");
      if(data.time_edit && data.edit_count_today===data.edit_soft_cap)showToast(`Session time edits today: ${data.edit_count_today}`,"warning");
    }catch(err){
      const unknown=!err.response || err.response.status>=500;
      if(unknown){frozen.current=submission;setUncertain(true);setError("Payment result unknown. Retry the same checkout; do not collect again.");}
      else {frozen.current=null;setUncertain(false);setError(err.response.status===404?"Checkout update is not ready. Nothing was charged.":err.userMessage||err.response?.data?.detail||"Checkout could not complete.");}
    }finally{lock.current=false;setFinalizing(false);onPendingChange?.(tableId,false);}
    if(saved){try{await onComplete?.();}catch{showToast("Payment saved. Floor refresh needs retry.","warning");}}
  }
  async function dismiss(afterClose){
    if(lock.current||uncertain||discardLock.current)return;
    const finish=typeof afterClose==="function"?afterClose:onClose;
    if(receipt){finish?.();return;}
    const dirty=customerDraft||timeDirty||timeOverride||JSON.stringify(customer)!==JSON.stringify(initialCustomer.current)||discount!=="none"||reason||cash||splitCash||reference||method!=="Cash";
    if(!dirty){finish?.();return;}
    discardLock.current=true;
    try{if(await requestConfirm({title:"Discard checkout edits?",message:"The table will stay open. No payment has been saved.",confirmLabel:"Discard edits",cancelLabel:"Keep editing",tone:"warning"}))finish?.();}finally{discardLock.current=false;}
  }
  const primary=uncertain?"Retry same checkout":method==="UPI"?`Mark UPI received · ${money(total)}`:method==="Split"?`Confirm Cash + UPI · ${money(total)}`:method==="Credit"?`Charge Credit · ${money(total)}`:`Collect Cash · ${money(total)}`;
  return <Drawer portal open={open} title={receipt?(receipt.payment_status==="credit"?"Charged to member Credit":"Payment complete"):`Checkout · ${tableId.toUpperCase()}`}
    onClose={locked?undefined:dismiss} className="checkout-panel fast-checkout"
    footer={receipt?<div className="fc-footer"><span><Check size={18}/>Receipt saved</span><Button variant="primary" onClick={onClose}>Next</Button></div>:quote&&<div className="fc-footer"><Button disabled={locked} onClick={dismiss}>Cancel</Button><Button variant="primary" loading={finalizing||loading} disabled={!uncertain&&(readOnly||!!invalid||blocked)} onClick={finalize}>{primary}</Button></div>}>
    {readOnly&&!receipt&&<Alert tone="warning">Table status needs refresh before a new payment. An unknown payment can still be recovered with Retry same checkout; do not collect again.</Alert>}
    {receipt?<ReceiptPreview receipt={receipt}/>:<>
      {loading&&!quote&&<SkeletonBlock rows={6} label="Preparing checkout"/>}
      {(quoteError||error)&&<Alert tone="danger"><span>{quoteError||error}</span>{!uncertain&&<Button disabled={finalizing} onClick={()=>reprice(true)}>Refresh bill</Button>}</Alert>}
      {quote&&<div className="fc-workspace" aria-busy={loading||finalizing}>
        <section className="fc-payment" aria-label="Payment">
          <header className="fc-total"><span>Total due</span><strong>{money(total)}</strong><small><Snowflake size={14}/>{formatDateTime(quote.session_ended_at)} · frozen</small></header>
          {loading&&<p className="fc-status" role="status">Updating bill...</p>}
          {quote.fast_checkout_version!==1&&<Alert tone="warning">Checkout update is not ready. Payment is disabled.</Alert>}
          <div className="fc-methods" role="group" aria-label="Payment method">{methods.map(([name,Glyph])=><Button key={name} aria-pressed={method===name} disabled={locked||loading} onClick={()=>chooseMethod(name)}>{createElement(Glyph,{size:18})}{name}</Button>)}</div>
          <CheckoutCustomer value={customer} label={quote.nm} onChange={changeCustomer} onDraftPending={setCustomerDraft} required={method==="Credit"} disabled={locked||loading}/>
          {(method==="Cash"||method==="Split")&&<div className="fc-cash">
            {method==="Split"&&<><label>Cash portion<Input aria-label="Cash portion" inputMode="numeric" value={splitCash} placeholder={String(Math.floor(total/2))} disabled={locked} onChange={e=>{setSplitCash(e.target.value);setCash("");setError("");}}/></label><p>UPI portion <strong>{money(plan.upi||0)}</strong></p></>}
            <label>Cash tendered<Input aria-label="Cash tendered" inputMode="numeric" value={cash} placeholder={String(plan.cash||0)} disabled={locked} onChange={e=>{setCash(e.target.value);setError("");}}/></label>
            <div className="fc-quick-cash" role="group" aria-label="Quick cash">{[...new Set([plan.cash,100,200,500,1000,Math.ceil((plan.cash||0)/100)*100])].filter(x=>x>=plan.cash&&x>=0).sort((a,b)=>a-b).slice(0,4).map((x,i)=><Button key={x} disabled={locked} onClick={()=>{setCash(String(x));setError("");}}>{i===0?"Exact":money(x)}</Button>)}</div>
            <div className="fc-change" role="status"><span>Change due</span><strong>{money(plan.change||0)}</strong></div>
          </div>}
          {(method==="UPI"||method==="Split")&&<section className="fc-upi" aria-label="UPI collection"><p>UPI due <strong>{money(method==="UPI"?total:plan.upi||0)}</strong></p><p>{quote.upi_id || "Counter QR"}</p><label>UPI reference (optional)<Input aria-label="UPI reference" maxLength={120} disabled={locked} value={reference} onChange={e=>setReference(e.target.value)}/></label><p>Confirm only after verifying the transfer.</p></section>}
          {method==="Credit"&&customer?.member_id&&<p className="fc-credit">{money(total)} outstanding on {quote.nm || "member"}. Not collected.</p>}
          {plan.error&&<p role="status" className="fc-validation">{plan.error}</p>}
          {timeDirty&&<p role="status" className="fc-validation">Apply or reset the time edit before payment.</p>}
        </section>
        <section className="fc-bill" aria-label="Itemized bill"><h3>{quote.nm||"Guest"} · {quote.tbl}</h3><BillLines bill={{...quote,discount_reason:reason}}/><PlayerAllocation bill={quote}/>
          {quote.held_order_count>0&&<Alert tone="warning">{quote.held_order_count} held order{quote.held_order_count===1?"":"s"} not sent or billed.<Button disabled={locked} onClick={()=>dismiss(onReviewHeld||onClose)}>Review held orders</Button></Alert>}
          {quote.checkout_blocked&&<Alert tone="warning">Close the open frame before checkout.</Alert>}
          {!!quote.rate_delta&&<Alert tone="info">Member rate {money(quote.original_rate)}/hr → {money(quote.rate)}/hr. Bill change {money(quote.rate_delta)}.</Alert>}
          <section className="fc-discount" aria-label="Discount"><h4>Discount{quote.can_discount===false?" · Owner only":""}</h4><div className="fc-discounts">{[["none","None"],["percent_5","5%"],["percent_10","10%"],["rupee","Rs off"]].map(([key,label])=><Button key={key} aria-pressed={discount===key} disabled={locked||loading||(quote.can_discount===false&&key!=="none")} onClick={()=>changeDiscount(key)}>{label}</Button>)}</div>
            {discount==="rupee"&&<label>Discount (max Rs 50)<Input aria-label="Discount amount" inputMode="numeric" value={discountValue} disabled={locked} onChange={e=>{const digits=e.target.value.replace(/\D/g,"");const v=digits?String(Math.min(50,Number(digits))):"";setDiscountValue(v);options.current.value=v;setLoading(true);clearTimeout(rupeeTimer.current);rupeeTimer.current=setTimeout(()=>reprice(),200);}}/></label>}
            {discount!=="none"&&<label>Discount reason<Input ref={reasonInput} aria-label="Discount reason" maxLength={200} value={reason} disabled={locked} onChange={e=>{setReason(e.target.value);setError("");}}/></label>}
          </section>
          {quote.can_edit_time&&<AdjustSessionTime quote={quote} value={timeOverride} onDirtyChange={setTimeDirty} disabled={locked||loading} onChange={value=>{proposal.current.time_override=value;setTimeOverride(value);reprice();}}/>}
        </section>
      </div>}
    </>}
  </Drawer>;
}
