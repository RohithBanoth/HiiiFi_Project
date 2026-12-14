from fastapi import FastAPI, Depends, HTTPException
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from database import Base, engine, get_db
from models import User
from schemas import SignupRequest
from security import hash_password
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
    except IntegrityError as error:
        db.rollback()
        raise HTTPException(status_code=409, detail="Username already exists")
    return {"message": "Account created successfully"}