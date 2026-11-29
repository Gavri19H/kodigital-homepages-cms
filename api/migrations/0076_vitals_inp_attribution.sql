ALTER TABLE vitals_samples ADD COLUMN inp_type TEXT;
ALTER TABLE vitals_samples ADD COLUMN inp_target TEXT;
ALTER TABLE vitals_samples ADD COLUMN inp_delay_ms REAL;
ALTER TABLE vitals_samples ADD COLUMN inp_proc_ms REAL;
ALTER TABLE vitals_samples ADD COLUMN inp_pres_ms REAL;
ALTER TABLE vitals_samples ADD COLUMN inp_t_ms REAL;
