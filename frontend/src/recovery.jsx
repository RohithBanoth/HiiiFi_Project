import {useRef,useState} from "react";

// Keep this order stable. Stored answers follow the same order.
const questions=[
  "What was the name of your first school?",
  "What was your childhood nickname?",
  "What was your favourite childhood game?"
];
export function Questions(){
  return <fieldset className="recovery-questions">
    <legend>Security questions</legend>
    <p>Use three different private answers. Made-up phrases are fine. Capital letters and extra spaces don’t matter.</p>
    {questions.map((question,i)=>
      <label key={question}>{i+1}. {question}
        <input name="answers" type="password" autoComplete="off" maxLength={128} required/>
      </label>
    )}
  </fieldset>;
}
async function post(url,payload){
  const response=await fetch(url,{
    method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload)
  });
  const data=await response.json();
  if(!response.ok){
    const detail=Array.isArray(data.detail)?data.detail.map(item=>item.msg).join(", "):data.detail;
    throw new Error(detail||"Please try again.");
  }
  return data;
}
function PasswordField({name,children}){
  return <label>{children}
    <input name={name} type="password" autoComplete={name==="current_password"?"current-password":"new-password"}
      minLength={name==="current_password"?1:8} maxLength={128} required/>
  </label>;
}
export function ForgotPassword({initialUsername,onBack}){
  const [username,setUsername]=useState(initialUsername);
  const [token,setToken]=useState("");
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  async function submit(event){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(event.currentTarget);
    setError("");
    setBusy(true);
    try{
      if(!token){
        const data=await post("/api/forgot-password/verify",{username,answers:fields.getAll("answers")});
        setToken(data.reset_token);
      }else{
        const new_password=fields.get("new_password");
        if(new_password!==fields.get("confirm"))throw new Error("Passwords do not match.");
        const data=await post("/api/forgot-password/reset",{reset_token:token,new_password});
        onBack(username,data.message);
      }
    }catch(err){
      setError(err.message);
    }finally{
      setBusy(false);
    }
  }
  return <>
    <h2>{token?"Choose a new password":"Forgot password?"}</h2>
    <p className="subtitle">{token?"You have 5 minutes. Changing your password signs you out on all devices.":"Enter the answers you saved for this account."}</p>
    <form key={token?"reset":"verify"} onSubmit={submit}>
      {token?<><PasswordField name="new_password">New password (8–128 characters)</PasswordField>
        <PasswordField name="confirm">Confirm new password</PasswordField></>:
        <><label>Username<input name="username" autoComplete="username" value={username} readOnly={busy}
          maxLength={50} onChange={e=>setUsername(e.target.value)} required/></label>
        <Questions/></>}
      {error&&<p className="recovery-error" role="alert">{error}</p>}
      <button className="submit-button" disabled={busy}>{busy?"Please wait…":token?"Change password":"Verify answers"}</button>
    </form>
    <div className="switch-text">
      {token&&<button className="switch-button" disabled={busy} onClick={()=>{setToken("");setError("");}}>Verify again</button>}
      <button className="switch-button" disabled={busy} onClick={()=>onBack(username)}>Back to sign in</button>
    </div>
  </>;
}
export function RecoverySettings(){
  const dialog=useRef(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [saved,setSaved]=useState(false);
  async function submit(event){
    event.preventDefault();
    if(busy)return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    setBusy(true);
    setError("");
    try{
      await post("/api/recovery/setup",{current_password:fields.get("current_password"),answers:fields.getAll("answers")});
      form.reset();
      setSaved(true);
    }catch(err){
      setError(err.message);
    }finally{
      setBusy(false);
    }
  }
  return <>
    <button type="button" className="switch-button recovery-open" onClick={()=>{
      setSaved(false);setError("");dialog.current.showModal();
    }}>Security questions</button>
    <dialog ref={dialog} className="recovery-dialog" aria-labelledby="recovery-title"
      onCancel={e=>{if(busy)e.preventDefault();}} onClose={()=>dialog.current?.querySelector("form")?.reset()}>
      <div className="auth-form">
        <h2 id="recovery-title">Account recovery</h2>
        {saved?<p role="status">Security answers saved. You can now use Forgot password on the sign-in page.</p>:
          <form onSubmit={submit}>
            <p>Save your answers or replace the previous set.</p>
            <PasswordField name="current_password">Current password</PasswordField>
            <Questions/>
            {error&&<p role="alert" className="recovery-error">{error}</p>}
            <button className="submit-button" disabled={busy}>{busy?"Saving…":"Save answers"}</button>
          </form>}
        <div className="switch-text"><button className="switch-button" disabled={busy} onClick={()=>dialog.current.close()}>{saved?"Done":"Cancel"}</button></div>
      </div>
    </dialog>
  </>;
}
