function evalMetrics = rul_analysis(engineTable, rulCap)
% RUL_ANALYSIS Generate piecewise run-to-failure RUL labels and evaluate baseline regression.
%
% Example:
%   tbl = load_engine_data('train_FD001.txt');
%   metrics = rul_analysis(tbl, 125);

    if nargin < 2 || isempty(rulCap)
        rulCap = 125;
    end

    units = unique(engineTable.unit_number);
    rulLabels = zeros(height(engineTable), 1);

    for i = 1:numel(units)
        mask = engineTable.unit_number == units(i);
        maxC = max(double(engineTable.operational_cycle(mask)));
        rawRul = maxC - double(engineTable.operational_cycle(mask));
        rulLabels(mask) = min(rulCap, max(0, rawRul));
    end

    features = {'s2', 's3', 's4', 's7', 's11', 's12', 's15', 's20', 's21'};
    splitIdx = max(1, floor(0.75 * numel(units)));
    trainUnits = units(1:splitIdx);
    valUnits = units(splitIdx+1:end);
    if isempty(valUnits)
        valUnits = trainUnits;
    end

    trainMask = ismember(engineTable.unit_number, trainUnits);
    valMask = ismember(engineTable.unit_number, valUnits);

    XTrain = table2array(engineTable(trainMask, features));
    yTrain = rulLabels(trainMask);
    XVal = table2array(engineTable(valMask, features));
    yVal = rulLabels(valMask);

    mu = mean(XTrain, 1);
    sd = max(std(XTrain, 0, 1), 1e-4);
    XTrainZ = (XTrain - mu) ./ sd;
    XValZ = (XVal - mu) ./ sd;

    % Ridge-regularized linear baseline for standalone MATLAB execution
    lambda = 5.0;
    beta = (XTrainZ' * XTrainZ + lambda * eye(size(XTrainZ, 2))) \ (XTrainZ' * (yTrain - mean(yTrain)));
    yPred = min(rulCap, max(0, mean(yTrain) + XValZ * beta));

    rmse = sqrt(mean((yPred - yVal) .^ 2));
    mae = mean(abs(yPred - yVal));

    evalMetrics = struct('RMSE', rmse, 'MAE', mae, 'TrainEngines', numel(trainUnits), 'ValEngines', numel(valUnits));

    figure('Name', 'EngineGuard RUL Validation', 'Color', 'w');
    scatter(yVal, yPred, 14, [0.11 0.31 0.85], 'filled', 'MarkerFaceAlpha', 0.5);
    hold on;
    plot([0 rulCap], [0 rulCap], '--k', 'LineWidth', 1.2);
    xlabel('Actual Piecewise RUL (Cycles)');
    ylabel('Predicted RUL (Cycles)');
    title(sprintf('Validation RUL Fit (RMSE = %.2f, MAE = %.2f)', rmse, mae));
    grid on;
end
