import json
import logging
from pathlib import Path
from datetime import datetime,timedelta,timezone
IST=timezone(timedelta(hours=5,minutes=30))
# Start logging before the project imports so the path is visible even if the database fails.
log_path=Path(__file__).resolve().parent/"logs"/"auth.log"
class ISTFormatter(logging.Formatter):
    def formatTime(self,record,datefmt=None):
        return datetime.fromtimestamp(record.created,IST).strftime("%Y-%m-%d %H:%M:%S IST")
logger=logging.getLogger("hiiifi.auth.file")
logger.setLevel(logging.INFO)
logger.propagate=False
try:
    log_path.parent.mkdir(parents=True,exist_ok=True)
    file_handler=logging.FileHandler(log_path,mode="a",encoding="utf-8")
except OSError as exc:
    raise RuntimeError(f"Cannot open HiiiFi log file {log_path}: {exc}") from exc
# Replace only this logger's handlers if the module is loaded again.
for previous in logger.handlers[:]:
    logger.removeHandler(previous)
    previous.close()
formatter=ISTFormatter("%(asctime)s | %(levelname)s | %(message)s")
for handler in (logging.StreamHandler(),file_handler):
    handler.setFormatter(formatter)
    logger.addHandler(handler)
logger.info("HiiiFi authentication logging started")
print(f"HiiiFi log file: {log_path}",flush=True)
from fastapi import BackgroundTasks,FastAPI,Depends,HTTPException,Response,Request,WebSocket,WebSocketDisconnect,Query
from sqlalchemy.orm import Session
from sqlalchemy.exc import IntegrityError
from sqlalchemy import or_,case
from starlette.concurrency import run_in_threadpool
from pydantic import ValidationError
from database import Base,engine,get_db,SessionLocal
from models import User,UserSession,Conversation,Message,UserRecovery
from schemas import RecoverySetup,RecoveryCheck,ResetPassword
from recovery import make_answers_hash,save_answers,check_answers,change_password
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from schemas import SignupRequest,SigninRequest,ConversationCreate,MessageCreate,MessageEdit
from security import hash_password,verify_password,generate_token,hash_token
Base.metadata.create_all(bind=engine)
app = FastAPI()
@app.exception_handler(RequestValidationError)
async def validation_error(request,exc):
    # FastAPI's default 422 may echo submitted passwords and answers.
    errors=[{"loc":e["loc"],"msg":e["msg"],"type":e["type"]} for e in exc.errors()]
    return JSONResponse(status_code=422,content={"detail":errors})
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
    logger.info("Signup started")
    existing_user = db.query(User).filter(User.username == data.username).first()
    if existing_user:
        logger.warning("Signup failed because the username already exists")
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
        db.flush()
        db.add(UserRecovery(user_id=new_user.id,answers_hash=make_answers_hash(data.answers)))
        db.commit()
    except IntegrityError:
        db.rollback()
        logger.warning("Signup rolled back after a database integrity error")
        raise HTTPException(status_code=409, detail="Username already exists")
    logger.info(f"Account created successfully for username {data.username!r}")
    return {"message": "Account created successfully"}
@app.post("/api/signin")
def signin(data: SigninRequest, response: Response, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.username == data.username).with_for_update().first()
    if not user:
        logger.warning("Signin failed | Account not found")
        raise HTTPException(status_code=401, detail="Invalid username")
    user_id=user.id
    logger.info(f"Signin attempt | user_id={user_id}")
    if not verify_password(data.password, user.password_hash):
        logger.warning(f"Signin failed | Invalid password | user_id={user_id}")
        raise HTTPException(status_code=401, detail="Invalid password")
    token = generate_token()
    new_session = UserSession(
        user_id=user_id,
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
    logger.info(f"Signed in successfully | user_id={user_id}")
    return {"message": "Sign In successful"}
def authenticate_token(token,db:Session):
    if not token:
        raise HTTPException(status_code=401,detail="Not authenticated")
    session=db.query(UserSession).filter(UserSession.token_hash==hash_token(token)).first()
    if not session:
        raise HTTPException(status_code=401,detail="Invalid session")
    if session.expires_at<=datetime.now(IST):
        raise HTTPException(status_code=401,detail="Session expired")
    user=db.query(User).filter(User.id==session.user_id).first()
    if not user:
        raise HTTPException(status_code=401,detail="User not found")
    return user
def get_current_user(request:Request,db:Session=Depends(get_db)):
    token=request.cookies.get("chat_session")
    return authenticate_token(token,db)
def get_ws_user_id(token):
    with SessionLocal() as db:
        user=authenticate_token(token,db)
        return user.id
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
@app.get("/api/conversations")
def get_conversations(user:User=Depends(get_current_user),db:Session=Depends(get_db)):
    other_user_id=case(
        (Conversation.user1_id==user.id,Conversation.user2_id),
        else_=Conversation.user1_id
    )
    conversations=db.query(Conversation,User).join(
        User,User.id==other_user_id
    ).filter(
        or_(
            Conversation.user1_id==user.id,
            Conversation.user2_id==user.id
        )
    ).order_by(Conversation.created_at.desc()).all()
    return [
        {
            "id":conversation.id,
            "other_user":{
                "id":other_user.id,
                "name":other_user.name,
                "username":other_user.username
            }
        }
        for conversation,other_user in conversations
    ]
@app.post("/api/conversations")
def create_conversation(data:ConversationCreate,user:User=Depends(get_current_user),db:Session=Depends(get_db)):
    if user.id==data.other_user_id:
        raise HTTPException(status_code=400,detail="Cannot create conversation with yourself")
    other_user=db.query(User).filter(User.id==data.other_user_id).first()
    if not other_user:
        raise HTTPException(status_code=404,detail="User not found")
    user1_id=min(user.id,other_user.id)
    user2_id=max(user.id,other_user.id)
    query=db.query(Conversation).filter(
        Conversation.user1_id==user1_id,
        Conversation.user2_id==user2_id
    )
    conversation=query.first()
    if not conversation:
        conversation=Conversation(
            user1_id=user1_id,
            user2_id=user2_id,
            created_at=datetime.now(IST)
        )
        try:
            db.add(conversation)
            db.commit()
            db.refresh(conversation)
        except IntegrityError:
            db.rollback()
            conversation=query.first()
            if not conversation:
                raise
    return {
        "id":conversation.id,
        "other_user":{
            "id":other_user.id,
            "name":other_user.name,
            "username":other_user.username
        }
    }
active_connections={}
ALLOWED_ORIGINS={
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://192.168.31.245:5173"
}
def get_user_conversation(conversation_id,user_id,db):
    conversation=db.query(Conversation).filter(
        Conversation.id==conversation_id,
        or_(
            Conversation.user1_id==user_id,
            Conversation.user2_id==user_id
        )
    ).first()
    if not conversation:
        raise HTTPException(status_code=404,detail="Conversation not found")
    return conversation
def message_data(message):
    return {
        "id":message.id,
        "conversation_id":message.conversation_id,
        "sender_id":message.sender_id,
        "content":message.content,
        "created_at":message.created_at.astimezone(IST).isoformat(),
        "edited_at":message.edited_at.astimezone(IST).isoformat(timespec="microseconds") if message.edited_at else None
    }
def save_message(token,data:MessageCreate):
    with SessionLocal() as db:
        user=authenticate_token(token,db)
        conversation=get_user_conversation(data.conversation_id,user.id,db)
        participants=(conversation.user1_id,conversation.user2_id)
        message=Message(
            conversation_id=conversation.id,
            sender_id=user.id,
            content=data.content,
            created_at=datetime.now(IST)
        )
        db.add(message)
        db.commit()
        db.refresh(message)
        return message_data(message),participants
def get_valid_session_hashes(token_hashes):
    with SessionLocal() as db:
        sessions=db.query(UserSession.token_hash).filter(
            UserSession.token_hash.in_(token_hashes),
            UserSession.expires_at>datetime.now(IST)
        ).all()
        return {session.token_hash for session in sessions}
async def broadcast_message(participants,message,event_type="message"):
    recipients=[]
    for connection,(user_id,token_hash) in active_connections.items():
        if user_id in participants:
            recipients.append((connection,token_hash))
    if not recipients:
        return
    valid_hashes=await run_in_threadpool(
        get_valid_session_hashes,
        [token_hash for connection,token_hash in recipients]
    )
    for connection,token_hash in recipients:
        if connection not in active_connections:
            continue
        try:
            if token_hash not in valid_hashes:
                active_connections.pop(connection,None)
                await connection.close(code=1008)
                continue
            await connection.send_json({
                "type":event_type,
                "data":message
            })
        except (WebSocketDisconnect,RuntimeError,OSError):
            active_connections.pop(connection,None)
@app.websocket("/ws/chat")
async def websocket_chat(websocket:WebSocket):
    if websocket.headers.get("origin") not in ALLOWED_ORIGINS:
        await websocket.close(code=1008)
        return
    token=websocket.cookies.get("chat_session")
    try:
        user_id=await run_in_threadpool(get_ws_user_id,token)
    except HTTPException:
        await websocket.close(code=1008)
        return
    await websocket.accept()
    active_connections[websocket]=(user_id,hash_token(token))
    try:
        await websocket.send_json({
            "type":"connected",
            "user_id":user_id
        })
        while True:
            received=await websocket.receive()
            if received["type"]=="websocket.disconnect":
                break
            try:
                received_data=json.loads(received.get("text") or "")
                data=MessageCreate.model_validate(received_data)
            except (json.JSONDecodeError,ValidationError):
                await websocket.send_json({
                    "type":"error",
                    "detail":"Invalid message data"
                })
                continue
            try:
                message,participants=await run_in_threadpool(save_message,token,data)
            except HTTPException as exc:
                await websocket.send_json({
                    "type":"error",
                    "detail":exc.detail
                })
                if exc.status_code==401:
                    await websocket.close(code=1008)
                    break
                continue
            await broadcast_message(participants,message)
    except WebSocketDisconnect:
        pass
    finally:
        active_connections.pop(websocket,None)
@app.get("/api/conversations/{conversation_id}/messages")
def get_messages(conversation_id:int,user:User=Depends(get_current_user),db:Session=Depends(get_db)):
    get_user_conversation(conversation_id,user.id,db)
    messages=db.query(Message).filter(
        Message.conversation_id==conversation_id
    ).order_by(Message.id.desc()).limit(20).all()
    return [message_data(message) for message in reversed(messages)]
@app.patch("/api/messages/{message_id}")
def edit_message(message_id:int,data:MessageEdit,tasks:BackgroundTasks,user:User=Depends(get_current_user),db:Session=Depends(get_db)):
    message=db.query(Message).filter(
        Message.id==message_id,
        Message.sender_id==user.id
    ).with_for_update().first()
    if not message:
        raise HTTPException(status_code=404,detail="Message not found or not yours")
    conversation=get_user_conversation(message.conversation_id,user.id,db)
    if message.content==data.content:
        return message_data(message)
    participants=(conversation.user1_id,conversation.user2_id)
    message.content=data.content
    message.edited_at=datetime.now(IST)
    updated=message_data(message)
    db.commit()
    tasks.add_task(broadcast_message,participants,updated,"message_edited")
    return updated
@app.post("/api/recovery/setup")
def setup_recovery(data:RecoverySetup,user:User=Depends(get_current_user),db:Session=Depends(get_db)):
    save_answers(db,user,data)
    return {"message":"Security answers saved."}
@app.post("/api/forgot-password/verify")
def verify_recovery(data:RecoveryCheck,response:Response,db:Session=Depends(get_db)):
    response.headers["Cache-Control"]="no-store"
    return {"reset_token":check_answers(db,data),"expires_in":300}
@app.post("/api/forgot-password/reset")
async def reset_password(data:ResetPassword,request:Request,response:Response):
    revoked=await run_in_threadpool(change_password,data)
    cookie=request.cookies.get("chat_session")
    if cookie and hash_token(cookie) in revoked:
        response.delete_cookie(key="chat_session",path="/")
    for connection,(_,token_hash) in list(active_connections.items()):
        if token_hash in revoked:
            active_connections.pop(connection,None)
            try:
                await connection.close(code=1008)
            except (WebSocketDisconnect,RuntimeError,OSError):
                pass
    return {"message":"Password changed. Sign in with your new password."}
