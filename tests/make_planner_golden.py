"""Write reference crane times from the Python engine for the web planner's tests.

    python tests/make_planner_golden.py
"""
import json, os, sys
import numpy as np
import pandas as pd
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
from crane_opt.config import CraneSpec, MotionModel, SiteSpec
from crane_opt.data import load_components
from crane_opt.model import Problem

rng = np.random.default_rng(7)
comps = load_components(os.path.join(ROOT, "data", "components_case3.csv"), storeys=3, floor_height=2.8)
cases = []
for i in range(40):
    crane = CraneSpec(slew_speed=float(rng.uniform(.04, .1)), trolley_speed=float(rng.uniform(.4, 1.6)),
                      hoist_speed_loaded=float(rng.uniform(.2, 1)), hoist_speed_empty=float(rng.uniform(.4, 2)))
    motion = MotionModel(alpha=float(rng.uniform(0, 1)), beta=float(rng.uniform(0, 1)), v1_vertical=False)
    p = Problem(comps, crane, motion, SiteSpec())
    C, P = rng.uniform(10, 90, 2), rng.uniform(10, 90, 2)
    k = int(rng.integers(0, p.N))
    Pd = np.broadcast_to(P, (p.N, 2))
    t = p.cycle_times(C, Pd, Pd, drop_last_return=False)
    cases.append(dict(slew=crane.slew_speed, trolley=crane.trolley_speed, up=crane.hoist_speed_loaded,
                      empty=crane.hoist_speed_empty, alpha=motion.alpha, beta=motion.beta, clearance=motion.clearance,
                      C=C.tolist(), P=P.tolist(), D=p.D[k].tolist(), Z=float(p.Z[k]), H=float(p.H[k]),
                      deliver=float(t["deliv"][k]), ret=float(t["ret"][k])))
# v1 whole-building total, the number in the FYP report
out = dict(cases=cases, report=dict(crane=[63.00000000000003, 5.878511346782554],
                                    pickup=[33.87218214379256, 41.5], total=3942.93))
json.dump(out, open(os.path.join(ROOT, "planner", "test", "golden.json"), "w"), indent=1)
print("wrote", len(cases), "cases")
