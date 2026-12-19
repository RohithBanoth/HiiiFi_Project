from pydantic import BaseModel,Field,field_validator
class SignupRequest(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    city: str = Field(min_length=1, max_length=100)
    country: str = Field(min_length=1, max_length=100)
    username: str = Field(min_length=3, max_length=50)
    password: str = Field(min_length=8, max_length=128)
class SigninRequest(BaseModel):
    username: str = Field(min_length=1, max_length=50)
    password: str = Field(min_length=1, max_length=128)
class ConversationCreate(BaseModel):
    other_user_id:int=Field(gt=0)
class MessageCreate(BaseModel):
    conversation_id:int=Field(gt=0)
    content:str=Field(min_length=1,max_length=2000)
    @field_validator("content",mode="before")
    @classmethod
    def validate_content(cls,value):
        if isinstance(value,str):
            return value.strip()
        return value