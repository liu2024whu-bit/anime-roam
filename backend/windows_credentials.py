"""Read and save this app's generic credentials with Windows Credential Manager."""

import ctypes
from ctypes import wintypes
import os


class _Credential(ctypes.Structure):
    _fields_ = [
        ("Flags", wintypes.DWORD),
        ("Type", wintypes.DWORD),
        ("TargetName", wintypes.LPWSTR),
        ("Comment", wintypes.LPWSTR),
        ("LastWritten", wintypes.FILETIME),
        ("CredentialBlobSize", wintypes.DWORD),
        ("CredentialBlob", ctypes.c_void_p),
        ("Persist", wintypes.DWORD),
        ("AttributeCount", wintypes.DWORD),
        ("Attributes", ctypes.c_void_p),
        ("TargetAlias", wintypes.LPWSTR),
        ("UserName", wintypes.LPWSTR),
    ]


_GENERIC = 1
_LOCAL_MACHINE = 2
_CredentialPointer = ctypes.POINTER(_Credential)
_wincred = ctypes.WinDLL("Advapi32.dll") if os.name == "nt" else None
if _wincred is not None:
    _wincred.CredReadW.argtypes = [
        wintypes.LPCWSTR, wintypes.DWORD, wintypes.DWORD, ctypes.POINTER(_CredentialPointer),
    ]
    _wincred.CredReadW.restype = wintypes.BOOL
    _wincred.CredWriteW.argtypes = [ctypes.POINTER(_Credential), wintypes.DWORD]
    _wincred.CredWriteW.restype = wintypes.BOOL
    _wincred.CredFree.argtypes = [ctypes.c_void_p]
    _wincred.CredFree.restype = None


def available():
    return _wincred is not None


def read(target):
    if not available():
        return ""
    entry = _CredentialPointer()
    if not _wincred.CredReadW(target, _GENERIC, 0, ctypes.byref(entry)):
        return ""
    try:
        blob = entry.contents
        data = ctypes.string_at(blob.CredentialBlob, blob.CredentialBlobSize)
        return data.decode("utf-16-le").rstrip("\x00").strip()
    except UnicodeError:
        return ""
    finally:
        _wincred.CredFree(entry)


def save(target, value, *, account):
    if not available():
        return False
    data = value.encode("utf-16-le")
    buffer = ctypes.create_string_buffer(data)
    entry = _Credential(
        Type=_GENERIC, TargetName=target, UserName=account, CredentialBlobSize=len(data),
        CredentialBlob=ctypes.addressof(buffer), Persist=_LOCAL_MACHINE,
    )
    try:
        return bool(_wincred.CredWriteW(ctypes.byref(entry), 0))
    finally:
        ctypes.memset(ctypes.addressof(buffer), 0, len(buffer))
