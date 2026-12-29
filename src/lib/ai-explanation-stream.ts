export type ExplanationEvent = {type:'delta';text:string} | {type:'done'} | {type:'error';message:string};
export function parseExplanationEvent(line:string):ExplanationEvent {
 const event:unknown=JSON.parse(line);
 if(typeof event!=='object' || event===null || !('type' in event)) throw new Error('The AI response could not be read.');
 if(event.type==='done') return {type:'done'};
 if(event.type==='delta' && 'text' in event && typeof event.text==='string') return {type:'delta',text:event.text};
 if(event.type==='error' && 'message' in event && typeof event.message==='string') return {type:'error',message:event.message};
 throw new Error('The AI response could not be read.');
}
export async function readExplanationStream(response:Response,onText:(text:string)=>void){
 if(!response.ok){const body=await response.json().catch(()=>null);throw new Error(body?.error ?? 'AI help is unavailable. Please try later.');}
 if(!response.body) throw new Error('No explanation was received.');
 const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',text='',done=false;
 const handle=(line:string)=>{if(!line.trim())return;const event=parseExplanationEvent(line);if(event.type==='error')throw new Error(event.message);if(event.type==='done')done=true;if(event.type==='delta'){text+=event.text;onText(text);}};
 try {for(;;){const chunk=await reader.read();if(chunk.done)break;buffer+=decoder.decode(chunk.value,{stream:true});let index:number;while((index=buffer.indexOf('\n'))>=0){handle(buffer.slice(0,index));buffer=buffer.slice(index+1);}}buffer+=decoder.decode();if(buffer.trim())handle(buffer);if(!done)throw new Error('The explanation was interrupted. Please ask your tutor to review it.');}finally{reader.releaseLock();}
}
