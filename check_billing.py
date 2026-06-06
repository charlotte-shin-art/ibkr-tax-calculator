# -*- coding: utf-8-sig -*-
import subprocess
import json
import sys

def run_cmd(cmd):
    # 환경변수 새로고침을 적용한 PowerShell 명령 실행
    full_cmd = (
        '$env:Path = [System.Environment]::GetEnvironmentVariable("Path","Machine") + '
        '";" + [System.Environment]::GetEnvironmentVariable("Path","User"); '
        f'{cmd}'
    )
    result = subprocess.run(["powershell", "-Command", full_cmd], capture_output=True, text=True, encoding="utf-8")
    return result.stdout, result.stderr

def main():
    print("기존 구글 클라우드 프로젝트 목록을 가져오는 중...")
    stdout, stderr = run_cmd("gcloud projects list --format=json")
    if not stdout.strip():
        print("프로젝트 목록을 가져오지 못했습니다. 에러:", stderr)
        sys.exit(1)
        
    try:
        projects = json.loads(stdout)
    except Exception as e:
        print("프로젝트 JSON 파싱 오류:", e)
        print("출력 결과:", stdout)
        sys.exit(1)
        
    print(f"총 {len(projects)}개의 프로젝트가 발견되었습니다. 결제(Billing) 연동 상태를 전수 조사합니다...\n")
    
    billing_active_projects = []
    
    for proj in projects:
        proj_id = proj.get("projectId")
        proj_name = proj.get("name")
        print(f"프로젝트 확인 중: {proj_name} ({proj_id}) ...")
        
        b_stdout, b_stderr = run_cmd(f"gcloud billing projects describe {proj_id} --format=json")
        if "billingEnabled" in b_stdout:
            try:
                b_info = json.loads(b_stdout)
                enabled = b_info.get("billingEnabled", False)
                if enabled:
                    print(f"  => [활성화됨] 결제 계정: {b_info.get('billingAccountName')}")
                    billing_active_projects.append((proj_id, proj_name, b_info.get('billingAccountName')))
                else:
                    print("  => [비활성화됨] 결제가 연동되지 않았습니다.")
            except Exception as e:
                print(f"  => [오류] 결제 정보 파싱 실패: {e}")
        else:
            print(f"  => [조회 불가] {b_stderr.strip()}")
            
    print("\n" + "="*50)
    if billing_active_projects:
        print("★ 결제가 활성화된 프로젝트 목록:")
        for pid, name, acct in billing_active_projects:
            print(f"- ID: {pid} (이름: {name}) | 결제 계정: {acct}")
    else:
        print("❌ 결제가 활성화된 프로젝트가 하나도 없습니다.")
    print("="*50)

if __name__ == "__main__":
    main()
