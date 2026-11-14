import importlib.util
from pathlib import Path
import unittest
import copy

path = Path(__file__).resolve().parents[1] / "scripts/audit-gap-campaign.py"
spec = importlib.util.spec_from_file_location("audit", path)
audit = importlib.util.module_from_spec(spec)
spec.loader.exec_module(audit)

class AuditFailures(unittest.TestCase):
    def setUp(self):
        self.spec = dict(id="01-node-10000-balanced-seed11",runtime="node",features=10000,profile="balanced",seed=11)
        self.cell = dict(spec=self.spec,candidate="TS-reference",command=["node","--max-old-space-size=5120","runner","--worker","10000","balanced","TS-reference","11"],outcome="skip",status=None,processWallSeconds=None,phaseTiming=None,error={"message":"host-memory-preflight"},resourceObservation=dict(admission=dict(requiredBytes=9*1024**3,availableBytes=8*1024**3),exactPeakQualified=False,retainedMemoryQualified=False,samples=[],sampleCount=0,sampledTreePeakBytes=0,failureCpuLowerBound=dict(userSeconds=0,systemSeconds=0)))
    def test_actual_admission_skip_has_no_fabricated_measurements(self):
        audit.audit_cell(self.cell,self.spec)
    def test_count_preserving_seed_mutation_is_rejected(self):
        self.cell["command"][-1]="23"
        with self.assertRaises(AssertionError): audit.audit_cell(self.cell,self.spec)
    def test_preflight_skip_cannot_hide_available_admission(self):
        self.cell["resourceObservation"]["admission"]["availableBytes"]=10*1024**3
        with self.assertRaises(AssertionError): audit.audit_cell(self.cell,self.spec)
    def test_fake_cpu_without_samples_is_rejected(self):
        self.cell["resourceObservation"]["failureCpuLowerBound"]["userSeconds"]=1
        with self.assertRaises(AssertionError): audit.audit_cell(self.cell,self.spec)
    def test_failed_sampling_never_qualifies_exact_peak(self):
        self.cell["resourceObservation"]["exactPeakQualified"]=True
        with self.assertRaises(AssertionError): audit.audit_cell(self.cell,self.spec)
    def timed_failure(self):
        r=copy.deepcopy(self.cell)
        r.update(outcome="fail", status=None, signal="SIGKILL", processWallSeconds=1, observedPeakBytes=0, error={"message":"capacity timeout"})
        r["resourceObservation"]["admission"]["availableBytes"]=10*1024**3
        r["resourceObservation"]["sampleErrors"]=0
        r["resourceObservation"]["lastProcessCounters"]=[]
        r["phaseTiming"]=dict(errors=[],records=[dict(event=dict(type="worker-start",atSeconds=0),receivedProcessSeconds=.1),dict(event=dict(type="phase-start",name="input-generation",category="overhead",startSeconds=.01,atSeconds=.01),receivedProcessSeconds=.11),dict(event=dict(type="phase-complete",name="input-generation",atSeconds=.21),receivedProcessSeconds=.31)],completedPhases=[dict(name="input-generation",category="overhead",startSeconds=.01,endSeconds=.21,wallSeconds=.21-.01)],completedCategoryWallSeconds=dict(processing=0,oracle=0,overhead=.21-.01),totalProcessingSeconds=None,workerBodyWallSeconds=None)
        return r
    def test_actual_interrupted_receipt_keeps_completed_phases_partial(self):
        audit.audit_cell(self.timed_failure(),self.spec)
    def test_oracle_time_cannot_be_relabelled_as_processing(self):
        r=self.timed_failure()
        r["phaseTiming"]["records"][1]["event"]["category"]="processing"
        with self.assertRaises(AssertionError):audit.audit_cell(r,self.spec)
    def test_raw_progress_and_reconstructed_totals_must_agree(self):
        r=self.timed_failure()
        r["phaseTiming"]["completedPhases"][0]["wallSeconds"]+=.01
        with self.assertRaises(AssertionError):audit.audit_cell(r,self.spec)
    def test_interruption_cannot_claim_completed_worker_total(self):
        r=self.timed_failure()
        r["phaseTiming"]["workerBodyWallSeconds"]=1
        with self.assertRaises(AssertionError):audit.audit_cell(r,self.spec)
if __name__=="__main__": unittest.main()
