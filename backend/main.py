from datetime import datetime, timedelta, timezone
from fastapi import FastAPI, Depends, HTTPException, Response, Request
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from database import Base, engine, get_db
from models import User, UserSession
from schemas import SignupRequest, SigninRequest
from security import hash_password, verify_password, generate_token, hash_token
IST = timezone(timedelta(hours=5, minutes=30))
Base.metadata.create_all(bind=engine)
app = FastAPI()
@app.get("/health")
def health():
    return {"status": "Backend is running"}
@app.get("/api/username/availability")
def check_username(username: str, db: Session = Depends(get_db)):
    existing_user = db.query(User).filter(User.username == username).first()
    if existing_user:
        return {"available": False, "message": "Username already exists"}
    return {"available": True, "message": "Username is available"}
@app.post("/api/signup", status_code=201)
def signup(data: SignupRequest, db: Session = Depends(get_db)):
    existing_user = db.query(User).filter(User.username == data.username).first()
    if existing_user:
        raise HTTPException(status_code=409, detail="Username already exists")
    new_user = User(
        name=data.name,
        city=data.city,
        country=data.country,
        username=data.username,
        password_hash=hash_password(data.password)
    )
    try:
        db.add(new_user)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username already exists")
    return {"message": "Account created successfully"}
@app.post("/api/signin")
def signin(data: SigninRequest, response: Response, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == data.username).first()
    if not user:
        raise HTTPException(status_code=401, detail="Invalid username")
    if not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid password")
    token = generate_token()
    new_session = UserSession(
        user_id=user.id,
        token_hash=hash_token(token),
        expires_at=datetime.now(IST) + timedelta(hours=2)
    )
    db.add(new_session)
    db.commit()
    response.set_cookie(
        key="chat_session",
        value=token,
        httponly=True,
        secure=False,
        samesite="lax",
        max_age=7200,
        path="/"
    )
    return {"message": "Sign In successful"}
def get_current_user(request: Request, db: Session = Depends(get_db)):
    token = request.cookies.get("chat_session")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    session = db.query(UserSession).filter(UserSession.token_hash == hash_token(token)).first()
    if not session:
        raise HTTPException(status_code=401, detail="Invalid session")
    if session.expires_at <= datetime.now(IST):
        raise HTTPException(status_code=401, detail="Session expired")
    user = db.query(User).filter(User.id == session.user_id).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user
@app.get("/api/me")
def me(user: User = Depends(get_current_user)):
    return {
        "id": user.id,
        "name": user.name,
        "username": user.username,
        "city": user.city,
        "country": user.country
    }
@app.post("/api/logout")
def logout(request: Request, response: Response, db: Session = Depends(get_db)):
    token = request.cookies.get("chat_session")
    if token:
        session = db.query(UserSession).filter(UserSession.token_hash == hash_token(token)).first()
        if session:
            db.delete(session)
            db.commit()
    response.delete_cookie(key="chat_session", path="/")
    return {"message": "Logout successful"}
@app.get("/api/users/search")
def search_users(username: str, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    users = db.query(User).filter(
        User.username.ilike(f"%{username}%"),
        User.id != user.id
    ).limit(20).all()
    return [
        {
            "id": result.id,
            "name": result.name,
            "username": result.username
        }
        for result in users
    ]