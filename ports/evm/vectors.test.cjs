const solc=require("solc"),fs=require("fs"),{Interface}=require("ethers");
(async()=>{const {createEVM}=await import("@ethereumjs/evm");const R=require("path").join(__dirname,"../../");
const out=JSON.parse(solc.compile(JSON.stringify({language:"Solidity",sources:{a:{content:fs.readFileSync(R+"ports/evm/BridgeCheck.sol","utf8")}},settings:{viaIR:true,optimizer:{enabled:true,runs:200},evmVersion:"shanghai",outputSelection:{"*":{"*":["abi","evm.deployedBytecode.object"]}}}})));
for(const e of out.errors||[])console.log(e.severity,e.formattedMessage.slice(0,300));
const c=out.contracts.a.BridgeCheck,I=new Interface(c.abi),code=Buffer.from(c.evm.deployedBytecode.object,"hex"),evm=await createEVM();
const names="OK SIZE RANGE NOT_CANONICAL MISSING_POINT MISSING_LINK FORCES STRENGTH BUCKLING BALANCE RIGIDITY".split(" ");let ok=0,gas={},bad=0;
for(const v of JSON.parse(fs.readFileSync(R+"vectors/bridge.json"))){const h=v.challenge;
const data=I.encodeFunctionData("check",[[h.supports,h.loads,h.required_links],v.points,v.links,v.forces,v.order.start,v.order.steps]);
const r=await evm.runCode({code,data:Uint8Array.from(Buffer.from(data.slice(2),"hex")),gasLimit:30000000n});
if(r.exceptionError){bad++;console.log(v.name,r.exceptionError);continue}
const [k,s,d]=I.decodeFunctionResult("check",r.returnValue);const good=names[Number(k)]===v.expect.code&&Number(s)===v.expect.score_mm&&(k!==0n||d==="0x"+v.expect.design_id);
if(good)ok++;else{bad++;if(bad<5)console.log("MISMATCH",v.name,names[Number(k)],v.expect)}
if(["king_20","warren"].includes(v.name))gas[v.name]=Number(r.executionGasUsed);}
console.log("solidity:",ok,"match,",bad,"differ; execution gas",gas,"code bytes",code.length);if(bad)process.exit(1)})();
