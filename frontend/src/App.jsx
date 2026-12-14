import { useState, useEffect } from "react";
import "./App.css";
function App() {
  const [mode, setMode] = useState("signin");
  const [username, setUsername] = useState("");
  const [availability, setAvailability] = useState(null);
  const [signupResult, setSignupResult] = useState(null);
  const [submitting, setSubmitting] = useState(false);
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
          setAvailability({ available: false, message: "Unable to check username" });
        }
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [username, mode]);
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
      setSignupResult({ success: false, message: "Unable to connect to backend" });
    } finally {
      setSubmitting(false);
    }
  }
  return (
    <div className="auth-container">
      <div className="orange-panel"></div>
      <div className="auth-panel">
        <div className="auth-form">
          <h1 className="logo">◉ HiiiFi</h1>
          <h2>{mode === "signin" ? "Sign In" : "Sign Up"}</h2>
          <p className="subtitle">
            {mode === "signin" ? "Welcome back to HiiiFi." : "Create your HiiiFi account."}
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
            <input type="text" name="username" placeholder="Enter your username"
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
            {mode === "signin" ? "Don't have an account?" : "Already have an account?"}
            <button type="button" className="switch-button" disabled={submitting}
              onClick={() => {
                setUsername("");
                setAvailability(null);
                setSignupResult(null);
                setMode(mode === "signin" ? "signup" : "signin");
              }}>
              {mode === "signin" ? "Create Account" : "Sign In"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
export default App;