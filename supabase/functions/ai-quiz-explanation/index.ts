import { corsHeaders } from 'npm:@supabase/supabase-js@2/cors';
import { createClient } from 'npm:@supabase/supabase-js@2';
import { z } from 'npm:zod@3';
import { GatewayError, streamResponse } from 'npm:@lovable.dev/ai-gateway@0.3.8';
import type {} from '../_shared/ai-gateway/models.d.ts';
import { explanationPrompt, TUTOR_INSTRUCTIONS } from './prompt.ts';
const Body = z.object({ questionId: z.string().uuid(), chosenIndex: z.number().int().min(-1).max(9) });
const json = (error: string, status: number) => new Response(JSON.stringify({error}), {status,headers:{...corsHeaders,'Content-Type':'application/json'}});
Deno.serve(async req => {
 if(req.method==='OPTIONS') return new Response('ok',{headers:corsHeaders});
 if(req.method!=='POST') return json('Use the quiz review button to request an explanation.',405);
 const authorization=req.headers.get('Authorization') ?? '';
 const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false}});
 const {data:{user},error:authError}=await db.auth.getUser(authorization.replace(/^Bearer\s+/i,''));
 if(authError || !user) return json('Sign in to get AI help with your quiz.',401);
 const parsed=Body.safeParse(await req.json().catch(()=>null));
 if(!parsed.success) return json('Choose a completed quiz question to explain.',400);
 const {questionId,chosenIndex}=parsed.data;
 const caller=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false}});
 const {data:attempt,error:attemptError}=await caller.from('quiz_attempts').select('id').eq('user_id',user.id).not('completed_at','is',null).contains('answers',[{id:questionId,chosen:chosenIndex<0?null:chosenIndex}]).limit(1).maybeSingle();
 if(attemptError) return json('Your saved quiz could not be checked. Please try later.',503);
 if(!attempt) return json('Submit and save this quiz while signed in before asking for AI help.',403);
 const {data:q,error:qError}=await caller.from('quiz_questions').select('exam_type,subject_key,topic,question_text,options,correct_index,explanation,image_url,access_level').eq('id',questionId).eq('is_published',true).maybeSingle();
 if(qError || !q) return json('This question is no longer available for review.',404);
 const {data:subscription,error:subscriptionError}=await caller.from('premium_subscriptions').select('id').eq('user_id',user.id).eq('status','active').lte('starts_at',new Date().toISOString()).gte('ends_at',new Date().toISOString()).limit(1).maybeSingle();
 if(subscriptionError) return json('Your access could not be checked. Please try later.',503);
 if(q.access_level==='premium' && !subscription) return json('An active premium subscription is required for this question.',403);
 const options=z.array(z.string()).min(2).max(10).safeParse(q.options);
 if(!options.success || chosenIndex>=options.data.length) return json('This question needs a tutor to check its answer choices.',400);
 const {data:reservation,error:reserveError}=await db.rpc('reserve_ai_quiz_explanation',{p_user_id:user.id,p_question_id:questionId,p_chosen_index:chosenIndex});
 if(reserveError || !reservation) return json('AI help could not be started. Please try later.',503);
 if(reservation.state==='limit') return json('You have used your 5 free AI explanations today. Try tomorrow or choose premium.',429);
 if(reservation.state==='generating') return json('Your explanation is still being prepared. Please do not start another request.',409);
 if(reservation.state==='failed') return json('This explanation could not be completed. Ask your tutor to review the question.',503);
 const encoder=new TextEncoder();
 const output=new ReadableStream({async start(controller){
  const send=(value:unknown)=>{try{controller.enqueue(encoder.encode(JSON.stringify(value)+'\n'));}catch{/* The server still finishes and saves after a disconnected browser. */}};
  let content='';
  try {
   if(reservation.state==='completed'){send({type:'delta',text:reservation.content});send({type:'done'});return;}
   const stream=await streamResponse({model:'openai/gpt-6.1-sol',instructions:TUTOR_INSTRUCTIONS,input:explanationPrompt({...q,options:options.data},chosenIndex)});
   let completed=false;
   for await(const event of stream){
    if(event.type==='response.output_text.delta'){content+=event.delta;send({type:'delta',text:event.delta});}
    if(event.type==='response.refusal.delta') throw new Error('The tutor could not explain this question.');
    if(event.type==='response.incomplete') throw new Error('The explanation did not finish.');
    if(event.type==='response.completed') completed=true;
   }
   if(!completed || !content.trim()) throw new Error('No completed explanation.');
   const {error}=await db.from('ai_quiz_explanations').update({status:'completed',content}).eq('id',reservation.id).eq('user_id',user.id);
   if(error) throw new Error('Explanation could not be saved.');
   send({type:'done'});
  } catch(error) {
   if(error instanceof GatewayError) console.error('AI explanation failed',{code:error.code,httpStatus:error.httpStatus,outcome:error.outcome,recovery:error.recovery,remote:error.remote,ids:error.ids});
   else console.error('AI explanation application failure');
   await db.from('ai_quiz_explanations').update({status:'failed',content}).eq('id',reservation.id).eq('user_id',user.id);
   const message=error instanceof GatewayError && error.code==='payment_required'?'AI help is temporarily unavailable because the website’s AI credits need replenishing. Please ask your tutor.':'AI help could not finish this explanation. Your quiz is safe; please ask your tutor to review it.';
   send({type:'error',message});
  } finally {try{controller.close();}catch{/* disconnected */}}
 }});
 return new Response(output,{headers:{...corsHeaders,'Content-Type':'application/x-ndjson','Cache-Control':'no-store'}});
});
