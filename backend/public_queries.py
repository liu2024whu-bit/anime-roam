"""Validate submitted public titles before querying an external service."""
import re
import unicodedata

LOCAL_PATH = re.compile(
    r"\\|^/|/$|/.*/|(?:^|\s)[a-z]:\s*/|(?:^|/)\.\.?(?:/|$)|"
    r"(?:^|/)(?:users|appdata|desktop|documents|downloads|home|mnt)\s*/|"
    r"\.(?:png|jpe?g|webp|pdf|docx?|txt|json|zip)(?:\s|$)", re.I)


def validate_query(value, *, catalog=False):
    if not isinstance(value, str) or any(unicodedata.category(char).startswith("C") for char in value):
        raise ValueError("请输入公开作品名或主题词，不要填写个人资料。")
    query = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", value)).strip()
    if catalog and not 1 <= len(query) <= 60:
        raise ValueError("请输入1至60个字的公开片名。")
    if not catalog and not 2 <= len(query) <= 48:
        raise ValueError("请输入2至48个字的公开作品名或主题词。")
    lowered = query.lower()
    sensitive = (
        r"https?\s*:|www\.|\.(?:com|cn|net|org|io|tv|edu|gov)(?:\b|/)|@|"
        r"(?:api[ _-]?key|access[ _-]?token|bearer|password|secret)\b|"
        r"\b(?:sk|ghp|github_pat)[_-][a-z0-9_-]{8,}|\b(?:AIza|AKIA)[a-z0-9_-]{12,}|"
        r"家住|联系地址|私人地址|定位信息|精确位置|经度|纬度|住址|收件|收货|门牌|手机号|电话|身份证|银行卡|验证码|密码|密钥|令牌|"
        r"邮箱|微信号|账号|学号|经纬度|坐标|实时位置|家庭地址|小区|单元|病历|诊断|GPS|"
        r"[-+]?\d{1,3}\.\d+\s*(?:[,、/]|\s)\s*[-+]?\d{1,3}\.\d+|\d{5,}|(?:\d[ .()+-]*){7,}|"
        r"(?:路|街|巷|弄|村)\s*\d+|\d+\s*(?:号|栋|幢|室)|"
        r"(?:省|自治区|市|县|区).{0,18}(?:市|县|区|镇|乡|路|街|巷)|"
        r"[a-z0-9_-]{28,}"
    )
    if re.search(sensitive, lowered, re.I) or LOCAL_PATH.search(query) or re.search(r"[<>{}=;|`$]", query):
        raise ValueError("只支持公开作品或主题词，请移除地址、联系方式、链接和密钥。")
    if not catalog and not re.search(r"[A-Za-z\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]", query):
        raise ValueError("请输入公开作品名或主题词。")
    return query
