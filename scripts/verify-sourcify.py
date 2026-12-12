"""Verifies the deployed game and its token on Sourcify (API v2) from the hardhat-deploy records.

    python3 scripts/verify-sourcify.py            # reads deployments/sepolia/LastPrice.json
"""
import glob, json, sys, time, urllib.request

CHAIN = 11155111
RPC = "https://ethereum-sepolia-rpc.publicnode.com"
API = "https://sourcify.dev/server/v2"


def call(url, body=None):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None,
                                 headers={"Content-Type": "application/json", "User-Agent": "verify-script"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read())
    except urllib.error.HTTPError as e:
        return {"httpError": e.code, **json.loads(e.read() or b"{}")}


def rpc(method, params):
    return call(RPC, {"jsonrpc": "2.0", "id": 1, "method": method, "params": params})["result"]


dep = json.load(open("deployments/sepolia/LastPrice.json"))
std = json.load(open(f"deployments/sepolia/solcInputs/{dep['solcInputHash']}.json"))
version = json.loads(dep["metadata"])["compiler"]["version"]
game = dep["address"]
# naira() is the token the game deployed in its constructor
token = "0x" + rpc("eth_call", [{"to": game, "data": "0x3b321346"}, "latest"])[-40:] if len(sys.argv) < 2 else sys.argv[1]

jobs = [
    (game, "contracts/LastPrice.sol:LastPrice", dep["transactionHash"]),
    (token, "contracts/MarketNaira.sol:MarketNaira", dep["transactionHash"]),
]
for address, identifier, tx in jobs:
    body = {"stdJsonInput": std, "compilerVersion": version, "contractIdentifier": identifier, "creationTransactionHash": tx}
    res = call(f"{API}/verify/{CHAIN}/{address}", body)
    job = res.get("verificationId")
    print(identifier, address, "->", job or res)
    while job:
        time.sleep(5)
        st = call(f"{API}/verify/{job}")
        if st.get("isJobCompleted"):
            c = st.get("contract", {})
            print("   match:", c.get("match"), "| creation:", c.get("creationMatch"), "| runtime:", c.get("runtimeMatch"), st.get("error") or "")
            break
