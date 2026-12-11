import { DeployFunction } from "hardhat-deploy/types";
import { HardhatRuntimeEnvironment } from "hardhat/types";

const func: DeployFunction = async function (hre: HardhatRuntimeEnvironment) {
  const { deployer } = await hre.getNamedAccounts();
  const { deploy } = hre.deployments;

  const deployed = await deploy("LastPrice", {
    from: deployer,
    log: true,
  });

  console.log(`LastPrice contract: `, deployed.address);
};
export default func;
func.id = "deploy_lastPrice"; // id required to prevent reexecution
func.tags = ["LastPrice"];
