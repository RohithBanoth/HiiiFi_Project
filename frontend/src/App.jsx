import { useState } from "react";
import "./App.css";
function App() {
  const [mode, setMode] = useState("signin");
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
          <form key={mode} onSubmit={(event) => event.preventDefault()}>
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
            <input type="text" name="username" placeholder="Enter your username" />
            <label>Password</label>
            <input type="password" name="password" placeholder="Enter your password" />
            <button type="submit" className="submit-button">
              {mode === "signin" ? "Sign In" : "Create Account"}
            </button>
          </form>
          <p className="switch-text">
            {mode === "signin" ? "Don't have an account?" : "Already have an account?"}
            <button type="button" className="switch-button"
              onClick={() => setMode(mode === "signin" ? "signup" : "signin")}>
              {mode === "signin" ? "Create Account" : "Sign In"}
            </button>
          </p>
        </div>
      </div>
    </div>
  );
}
export default App;