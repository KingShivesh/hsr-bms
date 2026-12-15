import { Copy, Printer, Share2, MessageCircle } from "lucide-react";
import { Button } from "../../components/ui/index.js";
import { useToast } from "../../components/toastContext.js";
import { formatCurrency as money } from "../../utils/format.js";
import { receiptText } from "./paymentModel.js";
import { tariffDescription } from "../sessions/tariffs.js";
import "./fast-checkout.css";
export function BillLines({bill}) {
  const items=Array.isArray(bill.food_items)?bill.food_items:[];
  const discount=bill.discount_amount??Math.max(0,Number(bill.ply||0)+Number(bill.famt||0)+Number(bill.gst_amt||0)-Number(bill.tot||0));
  return <dl className="fc-lines"><div><dt>{bill.tariff_mode&&bill.tariff_mode!=="hourly"?tariffDescription(bill):`Table time · ${bill.dur||0} min`}</dt><dd>{money(bill.ply)}</dd></div>
    {items.map((item,i)=><div key={item.id||i}><dt>{item.qty} × {item.item}{item.player_name&&<small>{item.player_name}</small>}{item.notes&&<small>{item.notes}</small>}</dt><dd>{money(item.price)}</dd></div>)}
    {!items.length&&Number(bill.famt)>0&&<div><dt>Food & drinks</dt><dd>{money(bill.famt)}</dd></div>}
    {!!bill.gst_amt&&<div><dt>Tax</dt><dd>{money(bill.gst_amt)}</dd></div>}
    {discount>0&&<div><dt>Discount{bill.discount_reason&&<small>{bill.discount_reason}</small>}</dt><dd>-{money(discount)}</dd></div>}
    <div className="fc-bill-total"><dt>Total</dt><dd>{money(bill.tot)}</dd></div></dl>;
}
export function PlayerAllocation({bill}) {
  const rows=Array.isArray(bill.player_breakdown)?bill.player_breakdown.filter(row=>row?.name):[];
  return rows.length>1?<section className="fc-allocation" aria-label="Player allocation"><h4>Player allocation</h4><dl className="fc-lines">{rows.map(row=><div key={row.name}><dt>{row.name}<small>Table {money(row.table??row.play)} · Food {money(row.food)}</small></dt><dd>{money(row.total)}</dd></div>)}</dl></section>:null;
}
export default function ReceiptPreview({receipt}) {
  const {showToast}=useToast();
  const details=receipt.payment_details?.length?receipt.payment_details:receipt.payment_split||[];
  async function copy(){try{await navigator.clipboard.writeText(receiptText(receipt));showToast("Receipt copied","success");}catch{showToast("Clipboard unavailable. Use Print or Share.","warning");}}
  async function share(){try{if(navigator.share)await navigator.share({title:"HSR receipt",text:receiptText(receipt)});else await copy();}catch(err){if(err.name!=="AbortError")showToast("Receipt could not be shared.","warning");}}
  return <div className="fc-receipt-wrap"><article className="fc-receipt" aria-label="Receipt preview"><header><strong>HSR BMS</strong><span>Receipt #{receipt.id||""} · {receipt.tbl}</span><span>{receipt.date}</span><span>{receipt.nm||"Guest"}</span></header><BillLines bill={receipt}/>
    <p>{receipt.payment_status==="credit"?`Outstanding member credit · ${money(receipt.tot)}`:`Paid · ${receipt.payment_method}`}</p>
    {details.map((row,i)=><div className="fc-receipt-payment" key={i}><span>{row.method} {money(row.amount)}</span>{row.tendered!=null&&<span>Cash tendered {money(row.tendered)} · Change {money(row.change)}</span>}{row.reference&&<span>UPI reference {row.reference}</span>}</div>)}
    {receipt.time_edit?.receipt_warning&&<p>Session time adjusted.</p>}
    <PlayerAllocation bill={receipt}/>
  </article><div className="fc-receipt-tools"><Button title="Print receipt" aria-label="Print receipt" className="fc-icon" onClick={()=>window.print()}><Printer size={20}/></Button><Button title="Copy receipt text" aria-label="Copy receipt text" className="fc-icon" onClick={copy}><Copy size={20}/></Button><Button title="Share receipt" aria-label="Share receipt" className="fc-icon" onClick={share}><Share2 size={20}/></Button><Button title="WhatsApp receipt text" aria-label="WhatsApp receipt text" className="fc-icon" onClick={()=>window.open(`https://wa.me/?text=${encodeURIComponent(receiptText(receipt))}`,"_blank","noopener,noreferrer")}><MessageCircle size={20}/></Button></div></div>;
}
