"""Install the small site runtime locally and start only on the loopback interface."""
import argparse
from hashlib import sha256
from pathlib import Path
import os
import subprocess
import sys
import venv

ROOT = Path(__file__).resolve().parent
LOCK = ROOT / "requirements.lock"
ENV = ROOT / ".venv-roam"


def prepare():
    runtime = ENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
    marker = ENV / ".roam-installed"
    fingerprint = sha256(LOCK.read_bytes()).hexdigest()
    if not runtime.is_file():
        if ENV.exists() and any(ENV.iterdir()) and not (ENV / "pyvenv.cfg").exists():
            raise RuntimeError("请将项目移到新目录，.venv-roam 已被其他文件占用。")
        print("正在创建本机运行环境…", flush=True)
        venv.create(ENV, with_pip=True)
    if not (ENV / "pyvenv.cfg").is_file():
        raise RuntimeError("未找到虚拟环境配置，请在新目录重新解压。")
    cmd = [str(runtime), "-B", "-X", "utf8"]
    test = [*cmd, "-c", "import bs4, soupsieve, typing_extensions, waitress"]
    if (marker.is_file() and marker.read_text(encoding="ascii") == fingerprint
            and subprocess.run(test, stderr=subprocess.DEVNULL).returncode == 0):
        return cmd
    print("正在安装并校验依赖，首次启动需要联网或可用的本地安装源。", flush=True)
    subprocess.run([*cmd, "-m", "pip", "--disable-pip-version-check", "install",
                    "--only-binary=:all:", "--require-hashes", "-r", str(LOCK)], check=True)
    subprocess.run(test, check=True)
    marker.write_text(fingerprint, encoding="ascii")
    return cmd


def main():
    parser = argparse.ArgumentParser(description="次元漫游本地启动器")
    parser.add_argument("--check", action="store_true", help="只检查运行环境和站内接口")
    parser.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    parser.add_argument("--port", type=int, default=4174, help="本机端口，0 表示自动选择")
    args = parser.parse_args()
    if sys.version_info < (3, 11):
        parser.error("请使用 Python 3.11 或更高版本，推荐 3.12。")
    if not 0 <= args.port <= 65535:
        parser.error("端口应在 0 至 65535 之间。")
    os.chdir(ROOT)
    try:
        runtime = prepare()
    except (OSError, RuntimeError, subprocess.CalledProcessError) as exc:
        print(f"准备失败。请检查 Python 的 venv 组件、目录权限和软件源。{exc}", file=sys.stderr)
        return 1
    if args.check:
        return subprocess.call([*runtime, "tools/check_cloud.py"])
    command = [*runtime, "server.py", "--portable", "--port", str(args.port)]
    if not args.no_open:
        command.append("--open")
    try:
        return subprocess.call(command)
    except KeyboardInterrupt:
        return 0


if __name__ == "__main__":
    sys.exit(main())
