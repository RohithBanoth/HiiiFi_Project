from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from database import Base, engine, get_db
from models import User
from schemas import SignupRequest, SigninRequest
from security import hash_password, verify_password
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
def signin(data: SigninRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == data.username).first()
    if not user:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    if not verify_password(data.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid password")
    return {"message": "Sign In successful"}