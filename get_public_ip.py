# -*- coding: utf-8-sig -*-
import urllib.request

def main():
    try:
        url = "https://api.ipify.org"
        req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req) as response:
            ip = response.read().decode('utf-8').strip()
            print(f"IP_SUCCESS:{ip}")
    except Exception as e:
        print(f"IP_FAIL:{e}")

if __name__ == "__main__":
    main()
