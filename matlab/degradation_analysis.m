function driftSummary = degradation_analysis(engineTable, unitNumber)
% DEGRADATION_ANALYSIS Quantify and visualize progressive gas-path degradation across cycles.
%
% Example:
%   tbl = load_engine_data('train_FD001.txt');
%   drift = degradation_analysis(tbl, 1);

    if nargin < 2 || isempty(unitNumber)
        unitNumber = 1;
    end

    unitRows = sortrows(engineTable(engineTable.unit_number == unitNumber, :), 'operational_cycle');
    if isempty(unitRows)
        error('EngineGuard:UnitNotFound', 'Engine unit %d not found in dataset.', unitNumber);
    end

    channels = {'s2', 's3', 's4', 's7', 's11', 's12', 's15', 's20', 's21'};
    n = numel(channels);
    EarlyMean = zeros(n, 1);
    LateMean = zeros(n, 1);
    PercentDrift = zeros(n, 1);

    earlyIdx = 1:min(20, height(unitRows));
    lateIdx = max(1, height(unitRows) - 19):height(unitRows);

    figure('Name', sprintf('Degradation Analysis - Unit %d', unitNumber), 'Color', 'w');
    hold on;
    colors = lines(4);

    for k = 1:n
        ch = channels{k};
        vals = double(unitRows.(ch));
        EarlyMean(k) = mean(vals(earlyIdx));
        LateMean(k) = mean(vals(lateIdx));
        PercentDrift(k) = ((LateMean(k) - EarlyMean(k)) / max(abs(EarlyMean(k)), 1e-6)) * 100;

        if k <= 4
            zNorm = (vals - EarlyMean(k)) / max(std(vals(earlyIdx)), 1e-4);
            plot(double(unitRows.operational_cycle), movmean(zNorm, 11), 'LineWidth', 1.8, 'Color', colors(k, :), 'DisplayName', ch);
        end
    end

    grid on;
    xlabel('Operational Cycle');
    ylabel('Smoothed Deviation from Nominal Baseline (\sigma)');
    title(sprintf('Unit %d Progressive Gas-Path Degradation Trends', unitNumber));
    legend('Location', 'northwest');

    SensorChannel = channels(:);
    driftSummary = table(SensorChannel, EarlyMean, LateMean, PercentDrift);
end
