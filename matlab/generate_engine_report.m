function generate_engine_report(filePath, unitNumber, outputDir)
% GENERATE_ENGINE_REPORT Run end-to-end MATLAB engineering analysis and export text dossier.
%
% Example:
%   generate_engine_report('train_FD001.txt', 1, './matlab_reports');

    if nargin < 2 || isempty(unitNumber)
        unitNumber = 1;
    end
    if nargin < 3 || isempty(outputDir)
        outputDir = './matlab_reports';
    end

    if ~isfolder(outputDir)
        mkdir(outputDir);
    end

    tbl = load_engine_data(filePath);
    stats = sensor_analysis(tbl, unitNumber);
    anomalies = anomaly_analysis(tbl, unitNumber, 3.2);
    drift = degradation_analysis(tbl, unitNumber);
    rulMetrics = rul_analysis(tbl, 125);

    reportPath = fullfile(outputDir, sprintf('engine_unit_%03d_report.txt', unitNumber));
    fid = fopen(reportPath, 'w');
    fprintf(fid, 'EngineGuard AI - MATLAB Engineering Analysis Report\n');
    fprintf(fid, '===================================================\n');
    fprintf(fid, 'Dataset: %s\n', filePath);
    fprintf(fid, 'Engine Unit: %d\n', unitNumber);
    fprintf(fid, 'Validation RMSE: %.3f cycles | MAE: %.3f cycles\n\n', rulMetrics.RMSE, rulMetrics.MAE);
    fprintf(fid, 'Detected Anomalies: %d\n', height(anomalies));
    fclose(fid);

    writetable(stats, fullfile(outputDir, sprintf('unit_%03d_sensor_stats.csv', unitNumber)));
    writetable(drift, fullfile(outputDir, sprintf('unit_%03d_degradation_drift.csv', unitNumber)));

    fprintf('[EngineGuard MATLAB] Engineering dossier exported to %s\n', reportPath);
end
