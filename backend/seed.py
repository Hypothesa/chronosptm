import random
from database import SessionLocal
from models import Study, Timepoint, PTMTarget, Observation

def seed_db():
    db = SessionLocal()
    
    # Check if we already have data
    if db.query(Study).first():
        print("Database already has data. Skipping seed.")
        return
    
    print("Injecting Dummy Study...")
    study = Study(name="Dummy Kinase Inhibitor Timecourse", disease_doid="DOID:162", condition="DrugX_10uM")
    db.add(study)
    db.commit()
    db.refresh(study)
    
    print("Creating Timepoints (0h, 2h, 4h, 8h)...")
    timepoints = []
    for t in [0.0, 2.0, 4.0, 8.0]:
        tp = Timepoint(study_id=study.id, time_value=t, time_unit="hours")
        db.add(tp)
        timepoints.append(tp)
    db.commit()
    
    print("Creating PTM Targets...")
    targets = [
        PTMTarget(uniprot_id="P04637", gene_name="TP53", modification_type="Phosphorylation", residue="S315"),
        PTMTarget(uniprot_id="P00533", gene_name="EGFR", modification_type="Phosphorylation", residue="Y1068"),
        PTMTarget(uniprot_id="P31749", gene_name="AKT1", modification_type="Phosphorylation", residue="S473")
    ]
    for target in targets:
        db.add(target)
    db.commit()
    
    print("Generating Observations...")
    for target in targets:
        db.refresh(target)
        for i, tp in enumerate(timepoints):
            db.refresh(tp)
            # TP53 goes up, EGFR goes down, AKT1 stays flat then drops
            if target.gene_name == "TP53":
                val = (i * 1.5) + random.uniform(-0.2, 0.2)
            elif target.gene_name == "EGFR":
                val = (-i * 1.2) + random.uniform(-0.2, 0.2)
            else:
                val = (0 if i < 2 else -2.5) + random.uniform(-0.1, 0.1)
                
            # Control (time 0) should ideally be close to 0 Log2FC
            if i == 0: val = 0.0 
            
            obs = Observation(ptm_target_id=target.id, timepoint_id=tp.id, log2fc=round(val, 2), is_imputed=False)
            db.add(obs)
            
    db.commit()
    print("Success! Database is now seeded with dummy time-series data.")

if __name__ == "__main__":
    seed_db()
