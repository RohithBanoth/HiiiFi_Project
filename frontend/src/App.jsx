import { useState, useEffect } from "react";
import "./App.css";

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
  },[currentUser]);
  async function handleSubmit(event) {
    event.preventDefault();
    if (submitting) return;
    const form = event.currentTarget;
    const formData = new FormData(form);
    const payload = Object.fromEntries(formData);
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
        setSignupResult({ success: true, message: data.message });
        form.reset();
        setUsername("");
        setAvailability(null);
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
      <div className="messenger-dashboard">
        <header className="messenger-header">
          <h1>◉ HiiiFi Messenger</h1>
          <div className="header-profile">
            <span>{currentUser.name}</span>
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
              <div className="conversation-window">
                <div className="conversation-header">
                  <div className="user-avatar">{selectedConversation.other_user.name.charAt(0).toUpperCase()}</div>
                  <div>
                    <h3>{selectedConversation.other_user.name}</h3>
                    <p>@{selectedConversation.other_user.username}</p>
                  </div>
                </div>
                <div className="empty-messages">No messages yet</div>
              </div>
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
            <label>Username</label>
            <input
              type="text"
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
            <label>Password</label>
            <input type="password" name="password" placeholder="Enter your password" />
            <button type="submit" className="submit-button" disabled={submitting}>
              {mode === "signin" ? "Sign In" : "Create Account"}
            </button>
            {signupResult && (
              <p style={{ color: signupResult.success ? "green" : "red" }}>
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
        </div>
      </div>
    </div>
  );
}
export default App;