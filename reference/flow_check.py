"""Second network type: deliveries. Same shape as the bridge check:
the designer submits a flow on every link, the checker confirms balance and limits."""
def check_flow(points, links, demand, flow):
    # demand: + needs goods, - supplies goods
    if sum(demand.values()) != 0: return False, "supply and demand differ"
    if len({(a,b) for a,b,_,_ in links}) != len(links): return False, "duplicate link"
    net = {p:0 for p in points}
    for (a,b,cap,cost), f in zip(links, flow, strict=True):
        if f < 0 or f > cap: return False, f"limit {a}-{b}"
        net[a] -= f; net[b] += f
    for p in points:
        if net[p] != demand.get(p,0): return False, f"balance {p}"
    return True, sum(cost for (_,_,_,cost), f in zip(links, flow) if f)
if __name__ == "__main__":
    pts="DXYAB"                                  # depot, two hubs, two towns
    L=[("D","X",60,5),("D","Y",60,4),("X","A",40,3),("Y","A",30,2),("Y","B",50,6),("X","B",30,4)]
    need={"D":-70,"A":40,"B":30}
    print("valid   ",check_flow(pts,L,need,[40,30,10,30,0,30]))
    print("lost goods",check_flow(pts,L,need,[40,30,10,30,0,20]))
    print("over limit",check_flow(pts,L,need,[0,70,0,40,30,0]))
