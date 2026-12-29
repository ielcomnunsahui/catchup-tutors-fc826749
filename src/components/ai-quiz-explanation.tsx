import { useState } from 'react';
import { Link } from 'react-router-dom';
import { BookOpenCheck, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { MathText } from '@/components/math-text';
import { supabase } from '@/integrations/supabase/client';
import { readExplanationStream } from '@/lib/ai-explanation-stream';
export function AiQuizExplanation({questionId,chosenIndex}:{questionId:string;chosenIndex:number}){
 const [loading,setLoading]=useState(false),[text,setText]=useState(''),[error,setError]=useState(''),[requested,setRequested]=useState(false),[needsLogin,setNeedsLogin]=useState(false);
 const explain=async()=>{
  if(loading || requested)return;
  setLoading(true);setError('');setNeedsLogin(false);
  try{
   const {data:{session}}=await supabase.auth.getSession();
   if(!session){setNeedsLogin(true);return;}
   setRequested(true);
   const response=await fetch(`${import.meta.env.VITE_SUPABASE_URL || 'https://mipbulqhxlleonoyjmyt.supabase.co'}/functions/v1/ai-quiz-explanation`,{method:'POST',headers:{Authorization:`Bearer ${session.access_token}`,'Content-Type':'application/json'},body:JSON.stringify({questionId,chosenIndex})});
   await readExplanationStream(response,setText);
  }catch(e){setError(e instanceof Error?e.message:'AI help could not load. Please ask your tutor.');}finally{setLoading(false);}
 };
 return <div className="mt-4 rounded-xl border border-primary/20 bg-primary/5 p-4">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="flex items-center gap-2 text-sm font-semibold"><BookOpenCheck className="size-4 text-primary"/>AI learning helper</p><p className="mt-1 text-xs text-muted-foreground">Step-by-step help with this completed question.</p></div><Button size="sm" variant="outline" onClick={explain} disabled={loading || requested}>{loading?<><Loader2 className="size-4 animate-spin"/>Preparing explanation…</>:text?'Explanation ready':'Explain my answer'}</Button></div>
  {needsLogin&&<p className="mt-3 text-sm">Sign in before starting a quiz to save your answers and get AI help. <Link className="font-semibold text-primary underline" to="/auth">Sign in</Link></p>}
  {text&&<div aria-live="polite" className="mt-4"><MathText block className="text-sm leading-7">{text}</MathText></div>}
  {error&&<p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
  <p className="mt-3 text-xs text-muted-foreground">5 free explanations daily · Unlimited with premium. AI can make mistakes; check important points with your tutor.</p>
 </div>;
}
