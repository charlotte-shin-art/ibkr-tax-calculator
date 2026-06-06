# -*- coding: utf-8-sig -*-
import subprocess
import time
import re
import sys
import os
import threading
import urllib.request

def main():
    print("=== [1/3] 로컬 FastAPI 서버 시작 중 ===")
    env = os.environ.copy()
    env["PORT"] = "8000"
    
    # stdout과 stderr을 리디렉션하지 않고 콘솔로 직접 출력하게 하여 버퍼가 차서 데드락이 걸리는 현상을 방지합니다.
    server_process = subprocess.Popen(
        [sys.executable, "main.py"],
        env=env
    )
    
    time.sleep(3)
    if server_process.poll() is not None:
        print("로컬 서버 기동 실패. 위 에러 로그를 확인하세요.")
        sys.exit(1)
    print("로컬 FastAPI 서버가 포트 8000에서 정상 시작되었습니다.")

    print("\n=== [2/3] localtunnel 외부 HTTPS 터널 개설 중 ===")
    # npx localtunnel --port 8000 실행
    # 윈도우에서는 npx가 powershell에서 npx.cmd로 실행될 수 있으므로 shell=True를 사용하거나 절대경로/확장자를 처리
    # 안전하게 shell=True를 주거나 powershell 명령으로 실행
    lt_cmd = ["npx", "localtunnel", "--port", "8000"]
    
    tunnel_process = subprocess.Popen(
        lt_cmd,
        stdout=subprocess.PIPE,
        stderr=subprocess.PIPE,
        text=True,
        encoding="utf-8",
        shell=True  # npx.cmd를 찾기 위해 윈도우 환경에서 shell=True 필수
    )
    
    tunnel_url = None
    start_time = time.time()
    
    print("localtunnel 서버로부터 외부 접속용 HTTPS URL을 받아오는 중...")
    while time.time() - start_time < 20:
        line = tunnel_process.stdout.readline()
        if not line:
            err_line = tunnel_process.stderr.readline()
            if err_line:
                print(f"[LT Error] {err_line.strip()}")
            time.sleep(0.5)
            continue
            
        print(f"[localtunnel] {line.strip()}")
        # your url is: https://xxx.loca.lt 형태 매칭
        match = re.search(r"https://[a-zA-Z0-9.-]+\.loca\.lt", line)
        if match:
            tunnel_url = match.group(0)
            break

    # localtunnel의 남은 출력을 백그라운드 스레드에서 지속적으로 비워내 데드락을 예방합니다.
    def drain_stream(stream, prefix):
        try:
            for l in stream:
                pass
        except Exception:
            pass

    threading.Thread(target=drain_stream, args=(tunnel_process.stdout, "[localtunnel]"), daemon=True).start()
    threading.Thread(target=drain_stream, args=(tunnel_process.stderr, "[localtunnel-err]"), daemon=True).start()
            
    if not tunnel_url:
        time.sleep(2)
        print("터널 주소 재탐색 중...")
        if tunnel_process.poll() is not None:
            print("localtunnel 프로세스가 종료되었습니다.")
            _, stderr = tunnel_process.communicate()
            print(stderr)
            server_process.terminate()
            sys.exit(1)
            
    # 외부 IP 가져오기 시도 (localtunnel 보안 바이패스 확인용)
    public_ip = "조회 실패 (네트워크 연결 확인 필요)"
    try:
        req = urllib.request.Request("https://api.ipify.org", headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req, timeout=5) as response:
            public_ip = response.read().decode('utf-8').strip()
    except Exception:
        pass

    print("\n=== [3/3] 배포 완료 ===")
    print("="*60)
    print("  ★ 실서버 배포에 성공했습니다! ★")
    print(f"  외부 접속 주소 (HTTPS): {tunnel_url}")
    print(f"  로컬 컴퓨터 외부 IP (Localtunnel 비밀번호): {public_ip}")
    print("  (이 터널링 프로세스가 유지되는 동안 전 세계 어디서나 접속 가능합니다)")
    print("  ※ 접속 시 최초 1회, 위 로컬 컴퓨터의 외부 IP 주소를 입력해야 화면이 열립니다.")
    print("="*60)
    
    with open("tunnel_url.txt", "w", encoding="utf-8") as f:
        f.write(tunnel_url if tunnel_url else "FAIL")

    try:
        while True:
            time.sleep(1)
            if server_process.poll() is not None:
                print("FastAPI 서버가 갑자기 종료되었습니다.")
                break
            if tunnel_process.poll() is not None:
                print("localtunnel이 갑자기 종료되었습니다.")
                break
    except KeyboardInterrupt:
        print("배포 서비스를 종료합니다...")
    finally:
        server_process.terminate()
        tunnel_process.terminate()

if __name__ == "__main__":
    main()
