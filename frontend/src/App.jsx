import {Questions,ForgotPassword,RecoverySettings} from "./Recovery";
import {useState,useEffect,useLayoutEffect,useCallback,useRef} from "react";
import "./App.css";
import "./chat.css";
function useChatSocket(userId,onMessage,onExpired){
  const socket=useRef(null);
  const callbacks=useRef({onMessage,onExpired});
  const [status,setStatus]=useState("Connecting");
  const [error,setError]=useState("");
  const [generation,setGeneration]=useState(0);
  useEffect(()=>{callbacks.current={onMessage,onExpired};});
  useEffect(()=>{
    if(!userId)return;
    let stopped=false,timer,attempts=0;
    const controller=new AbortController();
    function connect(){
      if(stopped)return;
      setStatus("Connecting");
      const protocol=location.protocol==="https:"?"wss":"ws";
      const ws=new WebSocket(protocol+"://"+location.host+"/ws/chat");
      socket.current=ws;
      ws.onmessage=event=>{
        if(stopped)return;
        let packet;
        try{packet=JSON.parse(event.data);}
        catch{setError("Unable to read the server response.");return;}
        if(packet.type==="connected"){
          if(packet.user_id!==userId){callbacks.current.onExpired();ws.close();return;}
          attempts=0;
          setStatus("Connected");
          setGeneration(n=>n+1);
        }else if((packet.type==="message" || packet.type==="message_edited") && packet.data){
          callbacks.current.onMessage(packet.data);
        }else if(packet.type==="error"){
          setError(packet.detail||"Message could not be sent.");
        }
      };
      ws.onclose=async()=>{
        if(stopped)return;
        socket.current=null;
        setStatus("Reconnecting");
        try{
          const response=await fetch("/api/me",{cache:"no-store",signal:controller.signal});
          if(response.status===401 || (response.ok && (await response.json()).id!==userId)){
            if(!stopped)callbacks.current.onExpired();
            return;
          }
        }catch{ /* Retry when connectivity returns. */ }
        if(!stopped)timer=setTimeout(connect,Math.min(1000*2**attempts++,15000));
      };
    }
    setError("");
    connect();
    return ()=>{
      stopped=true;
      controller.abort();
      clearTimeout(timer);
      socket.current?.close();
      socket.current=null;
    };
  },[userId]);
  const send=useCallback((conversation_id,content)=>{
    const ws=socket.current;
    if(status!=="Connected" || ws?.readyState!==WebSocket.OPEN)return false;
    try{
      ws.send(JSON.stringify({conversation_id,content}));
      setError("");
      return true;
    }catch{
      setError("Could not send. Check your connection.");
      return false;
    }
  },[status]);
  return {status,error,generation,send};
}
function mergeMessages(current,received){
  const byId=new Map(current.map(item=>[item.id,item]));
  for(const item of received){
    const saved=byId.get(item.id);
    // Edit times use IST with fixed precision so a delayed history response cannot undo a live edit.
    if(saved?.edited_at && (!item.edited_at || saved.edited_at>item.edited_at))continue;
    byId.set(item.id,item);
  }
  return [...byId.values()].sort((a,b)=>a.id-b.id);
}
const timestamp=new Intl.DateTimeFormat("en-IN",{
  timeZone:"Asia/Kolkata",day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"
});
function ChatPanel({conversation,userId,chat,receiver,onExpired,onBack}){
  const id=conversation.id;
  const other=conversation.other_user;
  const [messages,setMessages]=useState([]);
  const [draft,setDraft]=useState("");
  const [editId,setEditId]=useState(null);
  const [editText,setEditText]=useState("");
  const [editError,setEditError]=useState("");
  const [saving,setSaving]=useState(false);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [retry,setRetry]=useState(0);
  const list=useRef(null);
  useLayoutEffect(()=>{
    receiver.current=message=>{
      if(message.conversation_id!==id)return;
      setMessages(old=>{
        if(message.edited_at && old.length>=20 && message.id<old[0].id)return old;
        return mergeMessages(old,[message]);
      });
    };
    return ()=>{receiver.current=null;};
  },[receiver,id]);
  useEffect(()=>{
    const controller=new AbortController();
    async function loadHistory(){
      setLoading(true);
      setError("");
      try{
        const response=await fetch(`/api/conversations/${id}/messages`,{
          signal:controller.signal,cache:"no-store"
        });
        if(controller.signal.aborted)return;
        if(response.status===401){onExpired();return;}
        if(!response.ok)throw new Error();
        const history=await response.json();
        if(!Array.isArray(history))throw new Error();
        if(!controller.signal.aborted)setMessages(old=>mergeMessages(old,history));
      }catch{
        if(!controller.signal.aborted)setError("Could not load previous messages.");
      }finally{
        if(!controller.signal.aborted)setLoading(false);
      }
    }
    loadHistory();
    return ()=>controller.abort();
  },[id,chat.generation,retry,onExpired]);
  const lastMessageId=messages.at(-1)?.id;
  useLayoutEffect(()=>{
    list.current.scrollTop=list.current.scrollHeight;
  },[lastMessageId]);
  function startEdit(message){
    setEditId(message.id);
    setEditText(message.content);
    setEditError("");
  }
  async function saveEdit(event){
    event.preventDefault();
    const content=editText.trim();
    if(saving || !content || messages.find(item=>item.id===editId)?.content===content)return;
    setSaving(true);
    setEditError("");
    try{
      const response=await fetch(`/api/messages/${editId}`,{
        method:"PATCH",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify({content})
      });
      if(response.status===401){onExpired();return;}
      if(!response.ok){
        setEditError(response.status===404?"You can only edit your own messages.":"Could not save your edit. Try again.");
        return;
      }
      const updated=await response.json();
      setMessages(old=>mergeMessages(old,[updated]));
      setEditId(null);
    }catch{
      setEditError("Could not save your edit. Check your connection.");
    }finally{
      setSaving(false);
    }
  }
  function handleSend(event){
    event.preventDefault();
    const content=draft.trim();
    if(content && chat.send(id,content))setDraft("");
  }
  return (
    <section className="hf-chat" aria-label={"Chat with "+other.name}>
      <header className="hf-person">
        <button type="button" className="hf-back" onClick={onBack} aria-label="Back to conversations">←</button>
        <div className="user-avatar">{other.name.charAt(0).toUpperCase()}</div>
        <div><strong>{other.name}</strong><small>@{other.username}</small></div>
        <span className="hf-status" role="status">{chat.status}</span>
      </header>
      {error && <p role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
      <div className="hf-thread" ref={list} role="log" aria-label="Messages">
        {loading && <p>Loading messages…</p>}
        {!loading && !error && !messages.length && <p>No messages yet</p>}
        {messages.map(message=>(
          <div key={message.id} data-message-id={message.id}
            className={message.sender_id===userId?"hf-bubble hf-mine":"hf-bubble"}>
            {editId===message.id?(
              <form className="hf-edit-form" onSubmit={saveEdit}>
                <textarea aria-label="Edit message" autoFocus value={editText} rows={3} maxLength={2000}
                  disabled={saving} onChange={event=>setEditText(event.target.value)}
                  onKeyDown={event=>{
                    if(event.nativeEvent.isComposing)return;
                    if(event.key==="Escape")setEditId(null);
                    if(event.key==="Enter" && !event.shiftKey){
                      event.preventDefault();
                      event.currentTarget.form.requestSubmit();
                    }
                  }}/>
                {editError&&<div role="alert">{editError}</div>}
                <div className="hf-edit-actions">
                  <button type="button" disabled={saving} onClick={()=>setEditId(null)}>Cancel</button>
                  <button type="submit" disabled={saving || !editText.trim() || editText.trim()===message.content}>
                    {saving?"Saving…":"Save"}
                  </button>
                </div>
              </form>
            ):<>
              <span>{message.content}</span>
              <div className="hf-meta">
                {message.edited_at&&<time dateTime={message.edited_at}
                  title={timestamp.format(new Date(message.edited_at))+" IST"}>Edited</time>}
                <time dateTime={message.created_at}>{timestamp.format(new Date(message.created_at))} IST</time>
                {message.sender_id===userId&&<button type="button" disabled={editId!==null}
                  onClick={()=>startEdit(message)}>Edit</button>}
              </div>
            </>}
          </div>
        ))}
      </div>
      {chat.error && <div role="alert" className="hf-error">{chat.error}</div>}
      <form className="hf-compose" onSubmit={handleSend}>
        <input aria-label="Message" placeholder="Type a message" value={draft} maxLength={2000}
          onChange={event=>setDraft(event.target.value)} autoComplete="off"/>
        <button type="submit" disabled={!draft.trim() || chat.status!=="Connected"}>Send</button>
      </form>
    </section>
  );
}


async function getCurrentUser(signal) {
  const response = await fetch("/api/me", {
    signal,
    cache: "no-store"
  });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Unable to verify session");
  return await response.json();
}

function App() {
  const [mode, setMode] = useState("signin");
  const [username, setUsername] = useState("");
  const [availability, setAvailability] = useState(null);
  const [signupResult, setSignupResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [currentUser, setCurrentUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [authError, setAuthError] = useState(null);
  const [logoutError, setLogoutError] = useState(null);
  const [searchUsername,setSearchUsername]=useState("");
  const [searchResults,setSearchResults]=useState([]);
  const [searchError,setSearchError]=useState(null);
  const [conversations,setConversations]=useState([]);
  const [selectedConversation,setSelectedConversation]=useState(null);
  const [conversationError,setConversationError]=useState(null);
  const [conversationLoading,setConversationLoading]=useState(false);
  const [creatingConversation,setCreatingConversation]=useState(false);
  const receiver=useRef(null);
  const [refreshList,setRefreshList]=useState(0);
  const expireSession=useCallback(()=>{
    setCurrentUser(null);
    setSelectedConversation(null);
    setSearchUsername("");
    setUsername("");
    setMode("signin");
    setSignupResult({success:false,message:"Session ended. Please sign in again."});
  },[]);
  function receiveMessage(message){
    receiver.current?.(message);
    if(!conversations.some(item=>item.id===message.conversation_id)){
      setRefreshList(n=>n+1);
    }
  }
  const chat=useChatSocket(currentUser?.id,receiveMessage,expireSession);
  useEffect(() => {
    const controller = new AbortController();
    async function checkSession() {
      try {
        const user = await getCurrentUser(controller.signal);
        setCurrentUser(user);
      } catch (error) {
        if (error.name !== "AbortError") {
          setAuthError("Unable to verify session");
        }
      } finally {
        if (!controller.signal.aborted) {
          setAuthLoading(false);
        }
      }
    }
    checkSession();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (mode !== "signup" || !username.trim()) {
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/username/availability?username=${encodeURIComponent(username)}`,
          { signal: controller.signal }
        );
        if (!response.ok) {
          throw new Error("Unable to check username");
        }
        const data = await response.json();
        setAvailability(data);
      } catch (error) {
        if (error.name !== "AbortError") {
          setAvailability({
            available: false,
            message: "Unable to check username"
          });
        }
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [username, mode]);
  useEffect(()=>{
  if(!currentUser || !searchUsername.trim()){
    setSearchResults([]);
    setSearchError(null);
    return;
  }
  const controller=new AbortController();
  const timer=setTimeout(async()=>{
    try{
      const response=await fetch(
        `/api/users/search?username=${encodeURIComponent(searchUsername.trim())}`,
        {signal:controller.signal}
      );
      if(response.status===401){
        setCurrentUser(null);
        setSearchUsername("");
        return;
      }
      if(!response.ok){
        throw new Error("Search failed");
      }
      const data=await response.json();
      setSearchResults(data);
      setSearchError(null);
    }catch(error){
      if(error.name!=="AbortError"){
        setSearchResults([]);
        setSearchError("Unable to search users");
      }
    }
  },400);
  return ()=>{
    clearTimeout(timer);
    controller.abort();
  };
  },[searchUsername,currentUser]);
  useEffect(()=>{
  if(!currentUser){
    setConversations([]);
    setSelectedConversation(null);
    setConversationError(null);
    setConversationLoading(false);
    return;
  }
  const controller=new AbortController();
  async function loadConversations(){
    setConversationLoading(true);
    setConversationError(null);
    try{
      const response=await fetch("/api/conversations",{
        signal:controller.signal,
        cache:"no-store"
      });
      if(controller.signal.aborted)return;
      if(response.status===401){
        setCurrentUser(null);
        setMode("signin");
        return;
      }
      if(!response.ok){
        throw new Error("Unable to retrieve conversations");
      }
      const data=await response.json();
      if(!controller.signal.aborted){
        setConversations(data);
      }
    }catch(error){
      if(!controller.signal.aborted){
        setConversationError("Unable to retrieve conversations");
      }
    }finally{
      if(!controller.signal.aborted){
        setConversationLoading(false);
      }
    }
  }
  loadConversations();
  return ()=>controller.abort();
  },[currentUser,refreshList]);
  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload=mode==="signin"
      ?{username:formData.get("username"),password:formData.get("password")}
      :{...Object.fromEntries(formData),answers:formData.getAll("answers")};
    const endpoint = mode === "signup" ? "/api/signup" : "/api/signin";
    setSignupResult(null);
    setSubmitting(true);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      const data = await response.json();
      if (response.ok) {
        if (mode === "signin") {
          const user = await getCurrentUser();
          if (!user) {
            setSignupResult({
              success: false,
              message: "Unable to establish session"
            });
            return;
          }
          setCurrentUser(user);
        }
        form.reset();
        setAvailability(null);
        if(mode==="signup"){
          setUsername(payload.username);
          setMode("signin");
          setSignupResult({success:true,message:"Account created successfully. Sign in to continue."});
        }else{
          setUsername("");
        }
      } else {
        const message = Array.isArray(data.detail)
          ? data.detail.map(item => item.msg).join(", ")
          : data.detail || "Request failed";
        setSignupResult({ success: false, message });
      }
    } catch (error) {
      setSignupResult({
        success: false,
        message: "Unable to complete request"
      });
    } finally {
      setSubmitting(false);
    }
  }
  async function handleLogout() {
  setLogoutError(null);
  setSubmitting(true);
  try {
    const response = await fetch("/api/logout", {
      method: "POST"
    });
    if (!response.ok) {
      throw new Error("Logout failed");
    }
    setCurrentUser(null);
    setSearchUsername("");
    setSearchResults([]);
    setSearchError(null);
    setSignupResult(null);
    setUsername("");
    setAvailability(null);
    setMode("signin");
  } catch (error) {
    setLogoutError("Unable to logout. Please try again.");
  } finally {
    setSubmitting(false);
  }
}
async function handleCreateConversation(otherUserId){
  if(creatingConversation || conversationLoading)return;
  setCreatingConversation(true);
  setConversationError(null);
  try{
    const response=await fetch("/api/conversations",{
      method:"POST",
      headers:{"Content-Type":"application/json"},
      body:JSON.stringify({
        other_user_id:otherUserId
      })
    });
    if(response.status===401){
      setCurrentUser(null);
      setMode("signin");
      return;
    }
    if(!response.ok){
      throw new Error("Unable to create conversation");
    }
    const data=await response.json();
    setConversations(previous=>
      previous.some(item=>item.id===data.id)
        ?previous
        :[data,...previous]
    );
    setSelectedConversation(data);
    setSearchUsername("");
    setSearchResults([]);
  }catch(error){
    setConversationError("Unable to create conversation");
  }finally{
    setCreatingConversation(false);
  }
}
  if (authLoading) {
    return <h2>Loading HiiiFi...</h2>;
  }

  if (authError) {
    return (
      <div>
        <h2>{authError}</h2>
        <button onClick={() => window.location.reload()}>
          Retry
        </button>
      </div>
    );
  }

  if (currentUser) {
    return (
      <div className={selectedConversation?"messenger-dashboard hf-open":"messenger-dashboard"}>
        <header className="messenger-header">
          <h1>◉ HiiiFi Messenger</h1>
          <div className="header-profile">
            <span>{currentUser.name}</span>
            <RecoverySettings key={currentUser.id}/>
            <button className="logout-button" onClick={handleLogout} disabled={submitting || creatingConversation}>
              Logout
            </button>
          </div>
        </header>
        {logoutError && <p className="logout-error">{logoutError}</p>}
        <div className="messenger-body">
          <aside className="messenger-sidebar">
            <input
              className="user-search"
              type="text"
              placeholder="Search by username"
              value={searchUsername}
              disabled={submitting}
              onChange={(event)=>{
                setSearchUsername(event.target.value);
                setSearchResults([]);
                setSearchError(null);
              }}
            />
            {searchError && <p style={{color:"red"}}>{searchError}</p>}
            <div className="search-results">
              {searchResults.map(result=>(
                <button
                  type="button"
                  className="search-user"
                  key={result.id}
                  disabled={creatingConversation || conversationLoading || submitting}
                  onClick={()=>handleCreateConversation(result.id)}
                >
                  <div className="user-avatar">{result.name.charAt(0).toUpperCase()}</div>
                  <div>
                    <strong>{result.name}</strong>
                    <p>@{result.username}</p>
                  </div>
                </button>
              ))}
            </div>
            <h3>Conversations</h3>
            {conversationError && <p style={{color:"red"}}>{conversationError}</p>}
            {conversationLoading && <p>Loading conversations...</p>}
            {!conversationLoading && !conversationError && conversations.length===0 && (
              <div className="empty-conversations">No conversations yet</div>
            )}
            {conversations.map(conversation=>(
              <button
                type="button"
                key={conversation.id}
                disabled={creatingConversation || submitting}
                className={`search-user ${selectedConversation?.id===conversation.id?"active-conversation":""}`}
                onClick={()=>setSelectedConversation(conversation)}
              >
                <div className="user-avatar">{conversation.other_user.name.charAt(0).toUpperCase()}</div>
                <div>
                  <strong>{conversation.other_user.name}</strong>
                  <p>@{conversation.other_user.username}</p>
                </div>
              </button>
            ))}
          </aside>
          <main className="chat-area">
            {selectedConversation?(
              <ChatPanel key={selectedConversation.id} conversation={selectedConversation}
                chat={chat} userId={currentUser.id} receiver={receiver}
                onExpired={expireSession} onBack={()=>setSelectedConversation(null)}/>
            ):(
              <div className="chat-welcome">
                <div className="chat-logo">◉</div>
                <h2>Welcome to HiiiFi</h2>
                <p>Search for a user to start a conversation.</p>
              </div>
            )}
          </main>
        </div>
      </div>
    );
  }
  return (
    <div className="auth-container">
      <div className="orange-panel"></div>
      <div className="auth-panel">
        <div className="auth-form">
          <h1 className="logo">◉ HiiiFi</h1>
          {mode==="forgot"?(
            <ForgotPassword initialUsername={username} onBack={(name,message)=>{
              setUsername(name);
              setSignupResult(message?{success:true,message}:null);
              setMode("signin");
            }}/>
          ):<>
          <h2>{mode === "signin" ? "Sign In" : "Sign Up"}</h2>
          <p className="subtitle">
            {mode === "signin"
              ? "Welcome back to HiiiFi."
              : "Create your HiiiFi account."}
          </p>
          <form key={mode} onSubmit={handleSubmit}>
            {mode === "signup" && (
              <>
                <label>Name</label>
                <input type="text" name="name" placeholder="Enter your name" />
                <label>City</label>
                <input type="text" name="city" placeholder="Enter your city" />
                <label>Country</label>
                <input type="text" name="country" placeholder="Enter your country" />
              </>
            )}
            <label htmlFor="auth-username">Username</label>
            <input
              type="text"
              id="auth-username"
              autoComplete="username"
              required
              maxLength={50}
              name="username"
              placeholder="Enter your username"
              value={username}
              onChange={(event) => {
                setUsername(event.target.value);
                setAvailability(null);
              }}
            />
            {mode === "signup" && availability && (
              <p style={{ color: availability.available ? "green" : "red" }}>
                {availability.message}
              </p>
            )}
            <label htmlFor="auth-password">Password</label>
            <input type="password" name="password" id="auth-password" placeholder="Enter your password"
              autoComplete={mode==="signup"?"new-password":"current-password"} required maxLength={128}
              autoFocus={mode==="signin" && Boolean(signupResult?.success)}/>
            {mode==="signup"?<Questions/>:
              <button type="button" className="switch-button recovery-link" disabled={submitting}
                onClick={()=>{setSignupResult(null);setMode("forgot");}}>Forgot password?</button>}
            <button type="submit" className="submit-button" disabled={submitting}>
              {mode === "signin" ? "Sign In" : "Create Account"}
            </button>
            {signupResult && (
              <p role={signupResult.success?"status":"alert"} style={{ color: signupResult.success ? "green" : "red" }}>
                {signupResult.message}
              </p>
            )}
          </form>
          <p className="switch-text">
            {mode === "signin"
              ? "Don't have an account?"
              : "Already have an account?"}
            <button
              type="button"
              className="switch-button"
              disabled={submitting}
              onClick={() => {
                setUsername("");
                setAvailability(null);
                setSignupResult(null);
                setMode(mode === "signin" ? "signup" : "signin");
              }}
            >
              {mode === "signin" ? "Create Account" : "Sign In"}
            </button>
          </p>
          </>}
        </div>
      </div>
    </div>
  );
}
export default App;
