function anomalyTable = anomaly_analysis(engineTable, unitNumber, zThreshold)
% ANOMALY_ANALYSIS Identify unusual sensor behavior via baseline Z-score deviation.
%
% Example:
%   tbl = load_engine_data('train_FD001.txt');
%   anomalies = anomaly_analysis(tbl, 3, 3.2);

    if nargin < 2 || isempty(unitNumber)
        unitNumber = 1;
    end
    if nargin < 3 || isempty(zThreshold)
        zThreshold = 3.2;
    end

    unitRows = sortrows(engineTable(engineTable.unit_number == unitNumber, :), 'operational_cycle');
    if height(unitRows) < 20
        error('EngineGuard:InsufficientData', 'At least 20 cycles required for baseline calibration.');
    end

    channels = {'s2', 's3', 's4', 's7', 's9', 's11', 's12', 's15', 's17', 's20', 's21'};
    X = table2array(unitRows(:, channels));

    % Early nominal baseline (first 30% of operational cycles)
    baseCount = max(15, floor(0.30 * size(X, 1)));
    mu = mean(X(1:baseCount, :), 1);
    sigma = max(std(X(1:baseCount, :), 0, 1), 1e-4);

    Z = abs((X - mu) ./ sigma);
    [maxZ, maxIdx] = max(Z, [], 2);
    rmsZ = sqrt(mean(Z .^ 2, 2));

    flagIdx = find(maxZ >= zThreshold | rmsZ >= (zThreshold * 0.65));
    cycles = double(unitRows.operational_cycle(flagIdx));
    primarySensor = channels(maxIdx(flagIdx))';
    peakZ = maxZ(flagIdx);
    multivariateScore = rmsZ(flagIdx);

    Severity = cell(numel(flagIdx), 1);
    for i = 1:numel(flagIdx)
        if peakZ(i) >= 5.0 || multivariateScore(i) >= 3.2
            Severity{i} = 'Critical';
        elseif peakZ(i) >= 4.0
            Severity{i} = 'High';
        else
            Severity{i} = 'Medium';
        end
    end

    anomalyTable = table(cycles, primarySensor, peakZ, multivariateScore, Severity, ...
        'VariableNames', {'OperationalCycle', 'PrimarySensor', 'PeakZScore', 'MultivariateRMSZ', 'Severity'});

    figure('Name', sprintf('Anomaly Detection - Unit %d', unitNumber), 'Color', 'w');
    stem(double(unitRows.operational_cycle), rmsZ, 'Color', [0.11 0.31 0.85], 'Marker', 'none');
    hold on;
    yline(zThreshold * 0.65, '--r', 'Threshold');
    xlabel('Operational Cycle');
    ylabel('Multivariate RMS Z-Deviation');
    title(sprintf('Unit %d Multivariate Sensor Excursion Profile', unitNumber));
    grid on;
end
