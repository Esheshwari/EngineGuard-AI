function statsTable = sensor_analysis(engineTable, unitNumber, sensorChannels)
% SENSOR_ANALYSIS Compute descriptive statistics and plot sensor time-series.
%
% Example:
%   tbl = load_engine_data('train_FD001.txt');
%   stats = sensor_analysis(tbl, 1, {'s3', 's4', 's11', 's15'});

    if nargin < 2 || isempty(unitNumber)
        unitNumber = 1;
    end
    if nargin < 3 || isempty(sensorChannels)
        sensorChannels = {'s2', 's3', 's4', 's7', 's11', 's15', 's20', 's21'};
    end
    if isstring(sensorChannels)
        sensorChannels = cellstr(sensorChannels);
    end

    unitRows = engineTable(engineTable.unit_number == unitNumber, :);
    if isempty(unitRows)
        error('EngineGuard:UnitNotFound', 'Engine unit %d not found in dataset.', unitNumber);
    end
    unitRows = sortrows(unitRows, 'operational_cycle');

    n = numel(sensorChannels);
    MeanVal = zeros(n, 1);
    StdVal = zeros(n, 1);
    MinVal = zeros(n, 1);
    MaxVal = zeros(n, 1);
    MedianVal = zeros(n, 1);

    figure('Name', sprintf('EngineGuard Sensor Analysis - Unit %d', unitNumber), 'Color', 'w');
    numPlot = min(n, 4);

    for k = 1:n
        ch = sensorChannels{k};
        vals = double(unitRows.(ch));
        MeanVal(k) = mean(vals);
        StdVal(k) = std(vals);
        MinVal(k) = min(vals);
        MaxVal(k) = max(vals);
        MedianVal(k) = median(vals);

        if k <= numPlot
            subplot(numPlot, 1, k);
            ma = movmean(vals, 7);
            plot(double(unitRows.operational_cycle), vals, 'Color', [0.65 0.72 0.80], 'LineWidth', 1.0);
            hold on;
            plot(double(unitRows.operational_cycle), ma, 'Color', [0.04 0.12 0.25], 'LineWidth', 1.8);
            grid on;
            ylabel(ch, 'FontWeight', 'bold');
            if k == 1
                title(sprintf('Unit %d Sensor Trajectories & 7-Cycle Moving Average', unitNumber));
            end
            if k == numPlot
                xlabel('Operational Cycle');
            end
        end
    end

    SensorChannel = sensorChannels(:);
    statsTable = table(SensorChannel, MeanVal, StdVal, MedianVal, MinVal, MaxVal);
end
